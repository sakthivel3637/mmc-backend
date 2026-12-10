# Database Schema — Madurai Medical College Management System

- **Engine**: PostgreSQL + Prisma ORM (JavaScript)
- **Total Tables**: 47 normalized tables
- **Primary Keys**: UUID (`@default(uuid()) @db.Uuid`) on every table
- **Timestamps**: `created_at` and `updated_at` (`TIMESTAMPTZ(6)`, UTC storage, `Asia/Kolkata` display) maintained by Prisma AND PostgreSQL `BEFORE UPDATE` triggers on all 47 tables.

## Table Groups

1. **Authentication & Users (5)**: `users`, `roles`, `user_roles`, `password_resets`, `user_sessions`
2. **Academic Masters (11)**: `academic_years`, `courses`, `professional_years`, `semesters`, `departments`, `subjects`, `classes`, `batches`, `student_class_assignments`, `attendance_types`, `leave_types`
3. **Student & Staff Management (7)**: `students`, `parents`, `parent_student`, `wardens`, `faculty`, `warden_hostel_assignments`, `student_documents`
4. **Attendance Management (3)**: `attendance_sessions`, `attendance_records`, `attendance_modification_logs`
5. **Leave Management (4)**: `leave_applications`, `leave_approval_history`, `leave_attachments`, `leave_cancellations`
6. **Hostel Management (5)**: `hostels`, `hostel_blocks`, `hostel_rooms`, `hostel_allocations`, `hostel_movement_records`
7. **Timetable & Clinical Postings (4)**: `timetables`, `timetable_entries`, `clinical_postings`, `posting_student_assignments`
8. **Notifications (5)**: `notifications`, `notification_templates`, `notification_delivery_logs`, `announcements`, `announcement_recipients`
9. **System Management (3)**: `system_settings`, `audit_logs`, `file_uploads`

## Key Constraints & Triggers
- **Unique Constraints**: `users.username`, `users.email`, `students.register_number`, `students.admission_number`, `leave_applications.reference_number`, `parent_student(parent_id, student_id)`, `attendance_records(session_id, student_id)`.
- **Check Constraints**:
  - `academic_years`, `semesters`, `leave_applications`, `clinical_postings`: `end_date >= start_date`
  - `hostel_rooms`: `bed_capacity > 0`, `occupancy >= 0 AND occupancy <= bed_capacity`
  - `hostels`: `capacity > 0`
- **Partial Unique Index**: `hostel_allocations(student_id) WHERE status = 'ACTIVE' AND deleted_at IS NULL` prevents overlapping active room allocations.
- **BEFORE UPDATE Triggers**: `mmc_enforce_timestamps()` on all 47 tables ensures `created_at` is immutable and `updated_at` is updated to `NOW()`.
