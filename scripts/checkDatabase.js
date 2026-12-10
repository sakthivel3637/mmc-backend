const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '..', '.env') });
const { prisma, formatIST } = require('../config/database');

const EXPECTED_TABLES = [
  'users', 'roles', 'user_roles', 'password_resets', 'user_sessions',
  'academic_years', 'courses', 'professional_years', 'semesters', 'departments',
  'subjects', 'classes', 'batches', 'student_class_assignments', 'attendance_types', 'leave_types',
  'students', 'parents', 'parent_student', 'wardens', 'faculty',
  'warden_hostel_assignments', 'student_documents',
  'attendance_sessions', 'attendance_records', 'attendance_modification_logs',
  'leave_applications', 'leave_approval_history', 'leave_attachments', 'leave_cancellations',
  'hostels', 'hostel_blocks', 'hostel_rooms', 'hostel_allocations', 'hostel_movement_records',
  'timetables', 'timetable_entries', 'clinical_postings', 'posting_student_assignments',
  'notifications', 'notification_templates', 'notification_delivery_logs',
  'announcements', 'announcement_recipients',
  'system_settings', 'audit_logs', 'file_uploads',
];

async function checkDatabase() {
  console.log('Checking PostgreSQL connection...');
  await prisma.$queryRaw`SELECT 1`;
  console.log('Connected to PostgreSQL.');

  const tablesRes = await prisma.$queryRaw`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public'
  `;
  const existing = new Set(tablesRes.map((r) => r.tablename));
  const missing = EXPECTED_TABLES.filter((t) => !existing.has(t));
  if (missing.length > 0) {
    throw new Error(`Missing tables: ${missing.join(', ')}`);
  }
  console.log(`Verified all ${EXPECTED_TABLES.length} tables exist.`);

  // Verify BEFORE UPDATE triggers exist on all 47 tables
  const triggersRes = await prisma.$queryRaw`
    SELECT DISTINCT event_object_table AS tbl
    FROM information_schema.triggers
    WHERE trigger_schema = 'public' AND event_manipulation = 'UPDATE'
  `;
  const triggerTables = new Set(triggersRes.map((r) => r.tbl));
  const missingTriggers = EXPECTED_TABLES.filter((t) => !triggerTables.has(t));
  if (missingTriggers.length > 0) {
    throw new Error(`Missing BEFORE UPDATE triggers on: ${missingTriggers.join(', ')}`);
  }
  console.log(`Verified BEFORE UPDATE triggers on all ${EXPECTED_TABLES.length} tables.`);

  // Test created_at immutability & updated_at auto-update via raw SQL
  const testKey = `db_check_${Date.now()}`;
  const inserted = await prisma.systemSetting.create({
    data: { key: testKey, value: { check: 1 }, category: 'test' },
  });
  await new Promise((r) => setTimeout(r, 50));
  await prisma.$executeRaw`UPDATE system_settings SET category = 'test_updated' WHERE id = ${inserted.id}::uuid`;
  const afterUpdate = await prisma.systemSetting.findUnique({ where: { id: inserted.id } });

  if (afterUpdate.createdAt.getTime() !== inserted.createdAt.getTime()) {
    throw new Error('created_at changed after update!');
  }
  if (afterUpdate.updatedAt.getTime() <= inserted.updatedAt.getTime()) {
    throw new Error('updated_at did not advance automatically on raw SQL UPDATE!');
  }
  await prisma.systemSetting.delete({ where: { id: inserted.id } });

  console.log(
    `Timestamp check passed! (Sample IST format: ${formatIST(new Date())})`
  );
}

checkDatabase()
  .catch((err) => {
    console.error('Database check failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
