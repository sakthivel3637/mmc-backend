const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '..', '.env') });
const bcrypt = require('bcryptjs');
const { prisma } = require('../config/database');

async function createAdmin() {
  const email = (process.argv[2] || process.env.ADMIN_EMAIL || 'admin@mmc.edu.in').toLowerCase().trim();
  const password = process.argv[3] || process.env.ADMIN_PASSWORD || 'Admin@MMC2026';
  const fullName = process.argv[4] || process.env.ADMIN_NAME || 'Admin';
  const username = email.split('@')[0];

  const role = await prisma.role.upsert({
    where: { code: 'ADMIN' },
    update: {},
    create: { code: 'ADMIN', name: 'Administrator', description: 'Full institution control' },
  });

  const passwordHash = await bcrypt.hash(password, 10);
  const user = await prisma.user.upsert({
    where: { email },
    update: { fullName, passwordHash, isActive: true },
    create: { username, email, fullName, passwordHash, isActive: true },
  });

  await prisma.userRole.upsert({
    where: { userId_roleId: { userId: user.id, roleId: role.id } },
    update: {},
    create: { userId: user.id, roleId: role.id },
  });

  console.log(`Admin account ready: ${user.email} (${user.id})`);
}

createAdmin()
  .catch((err) => {
    console.error('Failed to create admin:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
