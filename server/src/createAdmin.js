import { ROLES, USER_STATUS } from '@capms/shared';
import { z } from 'zod';
import { requestContext } from './config/context.js';
import { connectDB, disconnectDB } from './config/db.js';
import { env } from './config/env.js';
import { User } from './models/index.js';
import { passwordLink } from './services/auth.service.js';

/**
 * Makes the first platform admin: node src/createAdmin.js "Name" email
 * Prints a link to set the password, because email is not set up yet at that point.
 */
export async function createAdmin(name, email) {
  const input = z.object({ name: z.string().trim().min(2).max(100), email: z.string().trim().toLowerCase().email() }).parse({ name, email });
  return requestContext.runUnscoped(async () => {
    const existing = await User.findOne({ email: input.email });
    // Run again for a new link, but only for an admin.
    if (existing && existing.role !== ROLES.ADMIN) throw new Error('A firm already uses this email');
    const user = existing || await User.create({ ...input, role: ROLES.ADMIN, status: USER_STATUS.ACTIVE, emailVerified: true });
    return passwordLink(user);
  });
}

if (process.argv[1]?.endsWith('createAdmin.js')) {
  try {
    await connectDB(env.MONGO_URI);
    console.log(`\nOpen this link within 15 minutes to set the password:\n${await createAdmin(process.argv[2], process.argv[3])}\n`);
  } catch (err) {
    console.error(`Could not make the admin: ${err.issues?.map((i) => `${i.path}: ${i.message}`).join(', ') || err.message}`);
    process.exitCode = 1;
  } finally {
    await disconnectDB();
  }
}
