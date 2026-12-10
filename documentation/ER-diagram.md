# Entity Relationship Diagram — Madurai Medical College Management System

```mermaid
erDiagram
    users ||--o{ user_roles : has
    roles ||--o{ user_roles : assigned_to
    users ||--o{ password_resets : requests
    users ||--o{ user_sessions : maintains
    users ||--o| students : profile
    users ||--o| parents : profile
    users ||--o| wardens : profile
    users ||--o| faculty : profile
    users ||--o{ notifications : receives
    users ||--o{ audit_logs : generates
    users ||--o{ file_uploads : uploads

    courses ||--o{ professional_years : contains
    academic_years ||--o{ semesters : spans
    professional_years ||--o{ semesters : has
    departments ||--o{ subjects : offers
    departments ||--o{ faculty : employs
    courses ||--o{ subjects : includes
    classes ||--o{ batches : splits_into
    students ||--o{ student_class_assignments : enrolled_in
    classes ||--o{ student_class_assignments : assigns

    parents ||--o{ parent_student : linked
    students ||--o{ parent_student : linked
    students ||--o{ student_documents : owns

    attendance_sessions ||--o{ attendance_records : contains
    students ||--o{ attendance_records : has
    attendance_records ||--o{ attendance_modification_logs : audited_by
    attendance_types ||--o{ attendance_sessions : categorizes

    students ||--o{ leave_applications : submits
    leave_types ||--o{ leave_applications : classifies
    leave_applications ||--o{ leave_approval_history : tracks
    leave_applications ||--o{ leave_attachments : attaches
    leave_applications ||--o| leave_cancellations : cancelled_by

    hostels ||--o{ hostel_blocks : has
    hostel_blocks ||--o{ hostel_rooms : contains
    hostels ||--o{ hostel_allocations : houses
    hostel_rooms ||--o{ hostel_allocations : occupies
    students ||--o{ hostel_allocations : allocated
    wardens ||--o{ warden_hostel_assignments : manages
    hostels ||--o{ warden_hostel_assignments : assigned_to
    students ||--o{ hostel_movement_records : logs
    wardens ||--o{ hostel_movement_records : records

    timetables ||--o{ timetable_entries : schedules
    departments ||--o{ clinical_postings : conducts
    batches ||--o{ clinical_postings : rotates
    clinical_postings ||--o{ posting_student_assignments : assigns
    students ||--o{ posting_student_assignments : attends

    notifications ||--o{ notification_delivery_logs : delivered_via
    announcements ||--o{ announcement_recipients : sent_to
```
