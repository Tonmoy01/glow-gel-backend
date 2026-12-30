import readline from 'node:readline';
import { z } from 'zod';
import { prisma, disconnectDatabase } from '../config/database.js';
import { hashPassword } from '../utils/crypto.js';
import { strongPasswordSchema } from '../validators/auth.validator.js';

const createAdminInputSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Name must be at least 2 characters long')
    .max(100, 'Name must not exceed 100 characters'),
  email: z.string().trim().email('A valid email address is required'),
  password: strongPasswordSchema,
});

/**
 * Parses CLI flags (--name, --email, --password, --allow-additional).
 * @param {string[]} argv
 */
function parseArgs(argv) {
  const args = { allowAdditional: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--allow-additional') {
      args.allowAdditional = true;
    } else if (arg === '--name' && argv[i + 1]) {
      args.name = argv[++i];
    } else if (arg === '--email' && argv[i + 1]) {
      args.email = argv[++i];
    } else if (arg === '--password' && argv[i + 1]) {
      args.password = argv[++i];
    }
  }
  return args;
}

/**
 * Prompts the user for input on stdin.
 * @param {readline.Interface} rl
 * @param {string} question
 * @returns {Promise<string>}
 */
function ask(rl, question) {
  return new Promise((resolve) => {
    rl.question(question, (answer) => resolve(answer));
  });
}

/**
 * Prompts for a password without echoing characters to the terminal when TTY is available.
 * @param {string} promptText
 * @returns {Promise<string>}
 */
function askHidden(promptText) {
  return new Promise((resolve) => {
    if (!process.stdin.isTTY) {
      const rl = readline.createInterface({
        input: process.stdin,
        output: process.stdout,
      });
      rl.question(promptText, (answer) => {
        rl.close();
        resolve(answer);
      });
      return;
    }

    process.stdout.write(promptText);
    const stdin = process.stdin;
    const wasRaw = stdin.isRaw;
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');

    let value = '';
    function onData(char) {
      if (char === '\r' || char === '\n' || char === '\u0004') {
        stdin.setRawMode(Boolean(wasRaw));
        stdin.pause();
        stdin.removeListener('data', onData);
        process.stdout.write('\n');
        resolve(value);
        return;
      }
      if (char === '\u0003') {
        stdin.setRawMode(Boolean(wasRaw));
        process.stdout.write('\n');
        process.exit(130);
      }
      if (char === '\u007f' || char === '\b') {
        if (value.length > 0) {
          value = value.slice(0, -1);
        }
        return;
      }
      value += char;
    }

    stdin.on('data', onData);
  });
}

async function main() {
  const cliArgs = parseArgs(process.argv.slice(2));

  try {
    const existingAdminCount = await prisma.user.count({
      where: { role: 'ADMIN' },
    });

    if (existingAdminCount > 0 && !cliArgs.allowAdditional) {
      console.error(
        'Error: An ADMIN account already exists. Pass --allow-additional to explicitly create another admin.'
      );
      process.exitCode = 1;
      return;
    }

    let name = cliArgs.name || process.env.ADMIN_NAME;
    let email = cliArgs.email || process.env.ADMIN_EMAIL;
    let password = cliArgs.password || process.env.ADMIN_PASSWORD;

    if (!name || !email) {
      const rl = readline.createInterface({
        input: process.stdin,
        output: process.stdout,
      });
      try {
        if (!name) {
          name = await ask(rl, 'Admin Name: ');
        }
        if (!email) {
          email = await ask(rl, 'Admin Email: ');
        }
      } finally {
        rl.close();
      }
    }

    if (!password) {
      password = await askHidden(
        'Admin Password (min 8 chars, upper, lower, number, special): '
      );
      const confirmPassword = await askHidden('Confirm Admin Password: ');
      if (password !== confirmPassword) {
        console.error('Error: Passwords do not match.');
        process.exitCode = 1;
        return;
      }
    }

    const parsed = createAdminInputSchema.safeParse({ name, email, password });
    if (!parsed.success) {
      console.error('Validation failed:');
      for (const issue of parsed.error.issues) {
        console.error(`  - ${issue.path.join('.')}: ${issue.message}`);
      }
      process.exitCode = 1;
      return;
    }

    const normalizedEmail = parsed.data.email.toLowerCase();

    const existingUser = await prisma.user.findUnique({
      where: { email: normalizedEmail },
    });

    if (existingUser) {
      console.error(
        `Error: An account with email "${normalizedEmail}" already exists.`
      );
      process.exitCode = 1;
      return;
    }

    const passwordHash = await hashPassword(parsed.data.password);

    const admin = await prisma.user.create({
      data: {
        name: parsed.data.name,
        email: normalizedEmail,
        passwordHash,
        role: 'ADMIN',
        isActive: true,
      },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        isActive: true,
        createdAt: true,
      },
    });

    console.log('Admin account created successfully:');
    console.log(JSON.stringify(admin, null, 2));
  } finally {
    await disconnectDatabase();
  }
}

main().catch((error) => {
  console.error('Failed to create admin account:', error.message);
  process.exit(1);
});
