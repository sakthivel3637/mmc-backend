const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '..', '.env') });
const { prisma } = require('../config/database');

const SEED_PROF_YEARS = [
  'First Professional MBBS',
  'Second Professional MBBS',
  'Third Professional Part I',
  'Third Professional Part II',
  'Internship / CRRI',
];

async function main() {
  console.log('=== PHASE 2: TRANSACTIONAL CLEANUP (OPTION B) ===');
  console.log('Keeping Course: MBBS and all user-created records.\n');

  const result = await prisma.$transaction(async (tx) => {
    const deleted = {};
    const kept = [];

    // 1. Seeded Hostel -> Blocks -> Rooms
    const seedHostel = await tx.hostel.findUnique({
      where: { name: 'Thamirabarani Men Hostel' },
    });
    if (seedHostel) {
      const allocCount = await tx.hostelAllocation.count({ where: { hostelId: seedHostel.id } });
      if (allocCount > 0) {
        kept.push(`Hostel: Thamirabarani Men Hostel (${allocCount} allocation(s))`);
      } else {
        const roomsRes = await tx.hostelRoom.deleteMany({ where: { hostelId: seedHostel.id } });

        // Re-parent any block referenced by a kept room (e.g. Room V-201 in Vaigai Men Hostel)
        const seedBlocks = await tx.hostelBlock.findMany({ where: { hostelId: seedHostel.id } });
        let deletedBlocks = 0;
        let reparentedBlocks = 0;
        for (const blk of seedBlocks) {
          const externalRoom = await tx.hostelRoom.findFirst({ where: { blockId: blk.id } });
          if (externalRoom) {
            await tx.hostelBlock.update({
              where: { id: blk.id },
              data: { hostelId: externalRoom.hostelId },
            });
            reparentedBlocks += 1;
          } else {
            await tx.hostelBlock.delete({ where: { id: blk.id } });
            deletedBlocks += 1;
          }
        }

        await tx.hostel.delete({ where: { id: seedHostel.id } });
        deleted.hostelRooms = roomsRes.count;
        deleted.hostelBlocksDeleted = deletedBlocks;
        deleted.hostelBlocksReparented = reparentedBlocks;
        deleted.hostels = 1;
      }
    }

    // 2. Seeded Batch ('MBBS-2025-A')
    const seedBatch = await tx.batch.findUnique({ where: { code: 'MBBS-2025-A' } });
    if (seedBatch) {
      const [cpRefs, scaRefs] = await Promise.all([
        tx.clinicalPosting.count({ where: { batchId: seedBatch.id } }),
        tx.studentClassAssignment.count({ where: { batchId: seedBatch.id } }),
      ]);
      if (cpRefs + scaRefs > 0) {
        kept.push(`Batch: MBBS-2025-A (referenced by ${cpRefs} clinical posting(s), ${scaRefs} class assignment(s))`);
      } else {
        await tx.batch.delete({ where: { id: seedBatch.id } });
        deleted.batches = 1;
      }
    }

    // 3. Seeded Class ('MBBS Phase I - 2025')
    const seedAy = await tx.academicYear.findUnique({ where: { name: '2025-2026' } });
    if (seedAy) {
      const seedClass = await tx.class.findUnique({
        where: { academicYearId_name: { academicYearId: seedAy.id, name: 'MBBS Phase I - 2025' } },
      });
      if (seedClass) {
        const [bRefs, scaRefs, ttRefs, attRefs] = await Promise.all([
          tx.batch.count({ where: { classId: seedClass.id } }),
          tx.studentClassAssignment.count({ where: { classId: seedClass.id } }),
          tx.timetable.count({ where: { classId: seedClass.id } }),
          tx.attendanceSession.count({ where: { classId: seedClass.id } }),
        ]);
        if (bRefs + scaRefs + ttRefs + attRefs > 0) {
          kept.push(`Class: MBBS Phase I - 2025 (referenced by ${bRefs} batch, ${scaRefs} assign, ${ttRefs} timetable, ${attRefs} att)`);
        } else {
          await tx.class.delete({ where: { id: seedClass.id } });
          deleted.classes = 1;
        }
      }
    }

    // 4. Seeded Subjects ('AN101', 'PY101')
    let deletedSubjects = 0;
    for (const code of ['AN101', 'PY101']) {
      const sub = await tx.subject.findUnique({ where: { code } });
      if (!sub) continue;
      const [ttEntryRefs, attRefs] = await Promise.all([
        tx.timetableEntry.count({ where: { subjectId: sub.id } }),
        tx.attendanceSession.count({ where: { subjectId: sub.id } }),
      ]);
      if (ttEntryRefs + attRefs > 0) {
        kept.push(`Subject: ${code} (referenced by ${ttEntryRefs} timetable entries, ${attRefs} attendance sessions)`);
      } else {
        await tx.subject.delete({ where: { id: sub.id } });
        deletedSubjects += 1;
      }
    }
    deleted.subjects = deletedSubjects;

    // 5. Seeded Semester ('Semester I' in '2025-2026')
    if (seedAy) {
      const sems = await tx.semester.findMany({
        where: { academicYearId: seedAy.id, name: 'Semester I' },
      });
      let deletedSems = 0;
      for (const sem of sems) {
        const clsRefs = await tx.class.count({ where: { semesterId: sem.id } });
        if (clsRefs > 0) {
          kept.push(`Semester: ${sem.name} (referenced by ${clsRefs} class(es))`);
        } else {
          await tx.semester.delete({ where: { id: sem.id } });
          deletedSems += 1;
        }
      }
      deleted.semesters = deletedSems;
    }

    // 6. Seeded Professional Years under Course 'MBBS' (preserving 'First Professional Phase I')
    const mbbsCourse = await tx.course.findUnique({ where: { code: 'MBBS' } });
    if (mbbsCourse) {
      const pys = await tx.professionalYear.findMany({
        where: { courseId: mbbsCourse.id, name: { in: SEED_PROF_YEARS } },
      });
      let deletedPys = 0;
      for (const py of pys) {
        const [stuRefs, clsRefs, subRefs, semRefs] = await Promise.all([
          tx.student.count({ where: { professionalYearId: py.id } }),
          tx.class.count({ where: { professionalYearId: py.id } }),
          tx.subject.count({ where: { professionalYearId: py.id } }),
          tx.semester.count({ where: { professionalYearId: py.id } }),
        ]);
        if (stuRefs + clsRefs + subRefs + semRefs > 0) {
          kept.push(`ProfYear: ${py.name} (referenced by ${stuRefs + clsRefs + subRefs + semRefs} record(s))`);
        } else {
          await tx.professionalYear.delete({ where: { id: py.id } });
          deletedPys += 1;
        }
      }
      deleted.professionalYears = deletedPys;
    }

    // 7. Seeded Academic Year ('2025-2026')
    if (seedAy) {
      const [stuRefs, clsRefs, semRefs] = await Promise.all([
        tx.student.count({ where: { academicYearId: seedAy.id } }),
        tx.class.count({ where: { academicYearId: seedAy.id } }),
        tx.semester.count({ where: { academicYearId: seedAy.id } }),
      ]);
      if (stuRefs + clsRefs + semRefs > 0) {
        kept.push(`AcademicYear: 2025-2026 (referenced by ${stuRefs} student, ${clsRefs} class, ${semRefs} semester)`);
      } else {
        await tx.academicYear.delete({ where: { id: seedAy.id } });
        deleted.academicYears = 1;
      }
    }

    return { deleted, kept };
  });

  console.log('Cleanup completed successfully. Deleted counts:');
  console.table(result.deleted);
  if (result.kept.length > 0) {
    console.log('\nKept (still referenced by user records):');
    result.kept.forEach((k) => console.log(`- ${k}`));
  }
}

main()
  .catch((err) => {
    console.error('Cleanup failed (rolled back):', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
