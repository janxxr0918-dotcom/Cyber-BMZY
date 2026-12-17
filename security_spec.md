# Security Specification — LuminaTeX Firestore Rules

## 1. Data Invariants
- Every document in `/documents/{docId}` MUST belong to `request.auth.uid` (`ownerId == request.auth.uid`) and require a verified email (`request.auth.token.email_verified == true`) for all writes.
- Every document in `/userPrefs/{userId}` MUST have `{userId} == request.auth.uid` and `userId == request.auth.uid`.
- No PII (`email`, `phone`, `address`) is persisted in either collection.
- All document IDs (`docId`, `userId`) must satisfy `isValidId()` (`^[a-zA-Z0-9_\-]+$`, max 128 chars).
- Timestamps (`createdAt`, `updatedAt`) MUST strictly equal `request.time`; `ownerId`, `userId`, and `createdAt` are immutable after creation.
- List queries on `/documents` MUST evaluate `resource.data.ownerId == request.auth.uid`; listing `/userPrefs` is strictly denied (`false`).

## 2. The "Dirty Dozen" Attack Payloads (All Must Be Denied)
1. **Identity Spoofing on Create**: Creating `/documents/doc1` with `ownerId: "victim_uid"`.
2. **Shadow Field Injection**: Creating `/documents/doc1` with extra ghost field `isAdmin: true`.
3. **ID Poisoning**: Creating `/documents/../../etc` or a 300-char ID.
4. **Oversized Content DoW**: Creating `/documents/doc1` with `title` > 120 chars or `content` > 200000 chars.
5. **Unverified Email Write**: Authenticated write where `request.auth.token.email_verified == false`.
6. **Client Timestamp Forgery**: Setting `createdAt` or `updatedAt` to a client timestamp instead of `request.time`.
7. **Owner Reassignment Update**: Updating `/documents/doc1` to change `ownerId` or `createdAt`.
8. **Cross-User Read**: Reading another user's `/documents/otherDoc` or `/userPrefs/otherUid`.
9. **Blanket Collection Scrape**: Querying `/documents` without `where('ownerId', '==', uid)`.
10. **Value Poisoning on Update**: Updating `title` to a boolean or empty string.
11. **Invalid Enum in Theme Prefs**: Setting `mode: "hacked"` or `glassOpacity: 99`.
12. **UserPrefs Listing Scrape**: Attempting `list` on `/userPrefs`.
