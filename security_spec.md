# Security Specification — CLEARMD MANAGEMENT

## 1. Data Invariants
1. **Default-Deny Catch-All**: All unmatched paths are explicitly denied (`allow read, write: if false`).
2. **Verified Identity**: Every privileged write and email-matched owner check requires `request.auth != null && request.auth.token.email_verified == true`.
3. **No Self-Assigned Privileges**: A newly authenticated non-owner user creating their own `/users/{uid}` document can ONLY set `role: 'pending'` and `isActive: false` (unless an exact matching invite exists, which is applied by owner or verified invite lookup), and can NEVER escalate `role`, `isActive`, or `permissions`.
4. **Locked Account Enforcement**: Any user with `isActive == false` in `/users/{uid}` is immediately blocked from reading or writing clinic operational data.
5. **Immutable Financial History**: Documents in `/payments/{paymentId}` and `/audit_logs/{logId}` CANNOT be updated or deleted by anyone (including receptionists). Corrections must be recorded as new `refund` or `adjustment` payment documents with a mandatory reason and audit log.
6. **Invoice Protection**: Paid or refunded invoices (`paymentStatus in ['paid', 'refunded']` or `isLocked == true`) cannot be modified by receptionists; only the Clinic Owner (`isOwner()`) may perform audited overrides/refunds.
7. **Granular Receptionist Permissions**: Receptionists can only perform operations explicitly granted in their `/users/{uid}.permissions` map (e.g., `canAddCustomer`, `canEditCustomer`, `canCreateAppointment`, `canEditAppointment`, `canUpdateAppointmentStatus`, `canCompleteService`, `canRecordPayment`, `canManageExpenses`).
8. **No Hard Deletions on Critical Records**: Customers, appointments, invoices, payments, expenses, and audit logs disallow hard delete for staff; soft delete (`isDeleted: true`) is restricted to authorized actions with audit logging.
9. **Strict Schema & Size Guards**: Every document enforces `hasAll` + `hasOnly` on create, `affectedKeys().hasOnly(...)` on update, `isValidId()` on single-doc paths, `.size()` bounds on every string/array, and `request.time` on server timestamps.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Privilege Escalation on Create**: Uninvited user creates `/users/{uid}` with `{ role: "owner", isActive: true }` -> MUST BE DENIED.
2. **Privilege Escalation on Update**: Receptionist updates own `/users/{uid}` to set `permissions.canViewReports: true` or `role: "owner"` -> MUST BE DENIED.
3. **Email Spoofing**: Unverified token (`email_verified: false`) with email `huongtts.219@gmail.com` tries to read `/customers` -> MUST BE DENIED.
4. **Locked Staff Access**: User with `isActive: false` attempts to create an appointment -> MUST BE DENIED.
5. **Shadow / Ghost Field Injection**: Staff sends `{ ..., isVerified: true, secretBackdoor: 1 }` to `/customers/{id}` -> MUST BE DENIED.
6. **Payment Deletion**: Staff or owner attempts `DELETE /payments/{paymentId}` -> MUST BE DENIED.
7. **Payment Tampering**: Staff attempts `UPDATE /payments/{paymentId}` to alter `exchangeRateToVnd` or `amountVnd` -> MUST BE DENIED.
8. **Audit Log Deletion/Tampering**: Any user attempts `UPDATE` or `DELETE` on `/audit_logs/{logId}` -> MUST BE DENIED.
9. **Locked Invoice Tampering**: Receptionist updates a `paid` invoice's `totalVnd` or `discountVnd` -> MUST BE DENIED.
10. **ID Poisoning**: Creating `/customers/` with a 500-char or regex-violating ID -> MUST BE DENIED.
11. **Timestamp Forgery**: Creating a customer/payment with a forged past `createdAt` instead of `request.time` -> MUST BE DENIED.
12. **Cross-Permission Abuse**: Receptionist with `canManageExpenses: false` tries to create `/expenses/{id}` -> MUST BE DENIED.
