# AURA Security Specification (Phase 0)

## Data Invariants
1. **Strict Ownership**: Every document under `/users/{userId}` and its subcollections (`prospects`, `chatSessions`, `messages`, `activity`) MUST belong strictly to `request.auth.uid == userId` with `request.auth.token.email_verified == true`.
2. **Parent Existence (No Orphaned Subcollections)**: Subcollection documents (`prospects`, `chatSessions`, `activity`) require the parent `/users/{userId}` document to exist (or be created atomically in the same batch via `existsAfter`). Messages under `chatSessions/{sessionId}/messages` require the parent `chatSessions/{sessionId}` document to exist (or be created atomically in the same batch).
3. **Immutable Ownership & Creation Timestamps**: `userId` and `createdAt` (plus `sessionId` on messages) are immutable after creation.
4. **Server-Enforced Temporal Integrity**: Every `create` MUST satisfy `createdAt == request.time && updatedAt == request.time`. Every `update` MUST satisfy `updatedAt == request.time`.
5. **Bounded Types & No Shadow Fields**: Every write validates required + allowed keys (`hasAll` / `hasOnly` on create; `affectedKeys().hasOnly(...)` on update), valid enums, bounded string lengths, and bounded list sizes.

## Dirty Dozen Adversarial Payloads (Must All Return PERMISSION_DENIED)
1. Unauthenticated read/write to `/users/userA`.
2. Unverified email (`email_verified: false`) writing to `/users/userA`.
3. Cross-user read/get/list (`userB` reading `/users/userA/prospects`).
4. Cross-user impersonation on create (`userB` writing `/users/userB/prospects/p1` with `userId: "userA"`).
5. Shadow/ghost field injection (`isAdmin: true` or `extraField: 1`) on `/users/userA` or `/users/userA/prospects/p1`.
6. Oversized document ID poisoning (`prospectId` > 128 chars or containing invalid characters like `$`).
7. Invalid score out of range (`score: 999` or `score: -10`) on `ProspectRecord`.
8. Invalid `confidenceLevel` or `outreachStatus` enum value on `ProspectRecord`.
9. Unbounded `sourceUrls` list (> 30 items) or `services` list (> 25 items) on `UserWorkspace`.
10. Client-forged timestamp (`createdAt` != `request.time` on create, or modifying `createdAt` on update).
11. Mutating immutable `userId` during an update to `ProspectRecord` or `ChatSession`.
12. Creating an orphaned `ChatMessage` under a non-existent `chatSessions/{sessionId}` without batch-creating the parent session.
