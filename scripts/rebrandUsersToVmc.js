require('dotenv').config();
const bcrypt = require('bcryptjs');
const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();

async function main() {
  const adminEmail = (process.env.ADMIN_EMAIL || 'admin@vmc.edu.in').toLowerCase().trim();
  const adminUsername = (process.env.ADMIN_USERNAME || 'admin@2026').toLowerCase().trim();
  const adminPassword = process.env.ADMIN_PASSWORD || 'Admin@123';
  const adminPasswordHash = await bcrypt.hash(adminPassword, 10);

  // 1. Update admin user from .env
  const existingAdmin = await prisma.user.findFirst({
    where: {
      OR: [
        { email: 'admin@mmc.edu.in' },
        { email: adminEmail },
        { username: 'mmc_admin' },
        { username: adminUsername },
      ],
    },
  });

  if (existingAdmin) {
    await prisma.user.update({
      where: { id: existingAdmin.id },
      data: {
        email: adminEmail,
        username: adminUsername,
        passwordHash: adminPasswordHash,
        isActive: true,
      },
    });
    console.log(`Updated admin user -> email: ${adminEmail}, username: ${adminUsername}`);
  } else {
    console.log('No existing admin user found to update.');
  }

  // 2. Update warden, student, and parent users (mmc -> vmc in email and username)
  const mmcUsers = await prisma.user.findMany({
    where: {
      OR: [
        { email: { contains: 'mmc', mode: 'insensitive' } },
        { username: { contains: 'mmc', mode: 'insensitive' } },
      ],
    },
  });

  let updatedUsers = 0;
  for (const u of mmcUsers) {
    if (existingAdmin && u.id === existingAdmin.id) continue;
    const nextEmail = u.email.replace(/mmc/gi, 'vmc');
    const nextUsername = u.username.replace(/mmc/gi, 'vmc');

    await prisma.user.update({
      where: { id: u.id },
      data: { email: nextEmail, username: nextUsername },
    });
    updatedUsers += 1;
  }
  console.log(`Updated ${updatedUsers} user(s) (mmc -> vmc in email/username).`);

  // 3. Update wardens table emails
  const mmcWardens = await prisma.warden.findMany({
    where: { email: { endsWith: '@mmc.edu.in' } },
  });
  for (const w of mmcWardens) {
    await prisma.warden.update({
      where: { id: w.id },
      data: { email: w.email.replace(/@mmc\.edu\.in$/i, '@vmc.edu.in') },
    });
  }
  console.log(`Updated ${mmcWardens.length} warden(s).`);

  // 4. Update parents table emails
  const mmcParents = await prisma.parent.findMany({
    where: { email: { contains: 'mmc', mode: 'insensitive' } },
  });
  for (const p of mmcParents) {
    await prisma.parent.update({
      where: { id: p.id },
      data: { email: p.email.replace(/mmc/gi, 'vmc') },
    });
  }
  console.log(`Updated ${mmcParents.length} parent(s).`);

  // 5. Update students table emails & studentCode (MMC... -> VMC...)
  const mmcStudents = await prisma.student.findMany({
    where: {
      OR: [
        { email: { contains: 'mmc', mode: 'insensitive' } },
        { studentCode: { startsWith: 'MMC' } },
      ],
    },
  });
  for (const s of mmcStudents) {
    await prisma.student.update({
      where: { id: s.id },
      data: {
        email: s.email ? s.email.replace(/mmc/gi, 'vmc') : s.email,
        studentCode: s.studentCode.startsWith('MMC')
          ? s.studentCode.replace(/^MMC/, 'VMC')
          : s.studentCode,
      },
    });
  }
  console.log(`Updated ${mmcStudents.length} student(s).`);
}

main()
  .catch((err) => {
    console.error('Rebrand script failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
