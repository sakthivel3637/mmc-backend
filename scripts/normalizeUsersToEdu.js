require('dotenv').config();
const bcrypt = require('bcryptjs');
const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();

const toNeutralEmail = (email) =>
  email
    .replace(/@(vmc|mmc)\.edu\.in$/i, '@edu.in')
    .replace(/(^|parent\.)(vmc|mmc)(?=\d)/gi, '$1stu');

const toNeutralUsername = (username) =>
  username
    .replace(/^(stu|par)_(vmc|mmc)(?=\d)/i, (_, rolePrefix) => `${rolePrefix.toLowerCase()}_stu`);

async function main() {
  const adminEmail = (process.env.ADMIN_EMAIL || 'admin@edu.in').toLowerCase().trim();
  const adminUsername = (process.env.ADMIN_USERNAME || 'admin@2026').toLowerCase().trim();
  const adminPassword = process.env.ADMIN_PASSWORD || 'Admin@123';
  const adminPasswordHash = await bcrypt.hash(adminPassword, 10);

  // 1. Update admin user from .env
  const existingAdmin = await prisma.user.findFirst({
    where: {
      OR: [
        { email: 'admin@vmc.edu.in' },
        { email: 'admin@mmc.edu.in' },
        { email: adminEmail },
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
  }

  // 2. Update warden, student, and parent users
  const targetUsers = await prisma.user.findMany({
    where: {
      OR: [
        { email: { contains: 'vmc', mode: 'insensitive' } },
        { email: { contains: 'mmc', mode: 'insensitive' } },
        { username: { contains: 'vmc', mode: 'insensitive' } },
        { username: { contains: 'mmc', mode: 'insensitive' } },
      ],
    },
  });

  let updatedUsers = 0;
  for (const u of targetUsers) {
    if (existingAdmin && u.id === existingAdmin.id) continue;
    const nextEmail = toNeutralEmail(u.email);
    const nextUsername = toNeutralUsername(u.username);
    if (nextEmail !== u.email || nextUsername !== u.username) {
      await prisma.user.update({
        where: { id: u.id },
        data: { email: nextEmail, username: nextUsername },
      });
      updatedUsers += 1;
    }
  }
  console.log(`Updated ${updatedUsers} user(s) to @edu.in / neutral usernames.`);

  // 3. Update wardens table emails
  const targetWardens = await prisma.warden.findMany({
    where: {
      OR: [
        { email: { endsWith: '@vmc.edu.in' } },
        { email: { endsWith: '@mmc.edu.in' } },
      ],
    },
  });
  for (const w of targetWardens) {
    await prisma.warden.update({
      where: { id: w.id },
      data: { email: w.email.replace(/@(vmc|mmc)\.edu\.in$/i, '@edu.in') },
    });
  }
  console.log(`Updated ${targetWardens.length} warden(s).`);

  // 4. Update parents table emails
  const targetParents = await prisma.parent.findMany({
    where: {
      OR: [
        { email: { contains: 'vmc', mode: 'insensitive' } },
        { email: { contains: 'mmc', mode: 'insensitive' } },
      ],
    },
  });
  for (const p of targetParents) {
    await prisma.parent.update({
      where: { id: p.id },
      data: { email: toNeutralEmail(p.email) },
    });
  }
  console.log(`Updated ${targetParents.length} parent(s).`);

  // 5. Update students table emails & studentCode (VMC.../MMC... -> STU...)
  const targetStudents = await prisma.student.findMany({
    where: {
      OR: [
        { email: { contains: 'vmc', mode: 'insensitive' } },
        { email: { contains: 'mmc', mode: 'insensitive' } },
        { studentCode: { startsWith: 'VMC' } },
        { studentCode: { startsWith: 'MMC' } },
      ],
    },
  });
  for (const s of targetStudents) {
    await prisma.student.update({
      where: { id: s.id },
      data: {
        email: s.email ? toNeutralEmail(s.email) : s.email,
        studentCode: s.studentCode.replace(/^(VMC|MMC)/, 'STU'),
      },
    });
  }
  console.log(`Updated ${targetStudents.length} student(s).`);
}

main()
  .catch((err) => {
    console.error('Normalize script failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
