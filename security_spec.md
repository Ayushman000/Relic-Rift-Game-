# Relic Rift — Security Specification (Phase 0 Security TDD)

## 1. Data Invariants
1. **Private Ledger Isolation**: `/users/{userId}` holds private shard/dust balances and loadout IDs; `allow list` is unconditionally `false`, `allow get` is strictly `isOwner(userId)`.
2. **Bounded Progression & Dust Integrity**: Starter account shards are fixed at `250`, starter `craftingDust` at `40`, run shard rewards capped at `+2500` per run, and shatter dust delta capped at `+240` per forge action.
3. **Public Trophy Room PII Isolation**: `/profiles/{userId}` contains zero PII (`hasOnly` allowlist), bounds `showcaseRelics` to `<= 3` items, and allows writes exclusively by `isVerifiedOwner(userId)`.
4. **Once-Per-Day Daily Challenge Integrity**: `/dailyRuns/{runId}` enforces deterministic document ID `dailyDate + '_' + request.auth.uid`, strict date regex `^[0-9]{4}-[0-9]{2}-[0-9]{2}$`, and `allow update, delete: if false` so each player has exactly one immutable official score per day.
5. **Relic Stat & Rarity Bounds**: Every relic in `/relics/{relicId}` and `/listings/{listingId}` is constrained to strict per-rarity `perkValue` and `powerRating` ceilings across `common`, `rare`, `epic`, `legendary`, `mythic`, and `corrupted`, plus bounded string lengths on `lore` (`<= 220`), `activeEffect` (`<= 140`), and `curse` (`<= 140`).
6. **Atomic Escrow Trades**: Purchasing a listing atomically verifies buyer shard deduction (`getAfter`), relic ownership transfer (`ownerId == request.auth.uid`), listing terminal state (`'sold'`), and immutable trade receipt (`payoutClaimed: false -> true` single-claim seller escrow).

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unverified Email Write**: `auth.token.email_verified = false` creating `/dailyRuns/{id}` or `/profiles/{uid}` -> DENIED.
2. **Cross-User Ledger Read**: User B reading `/users/userA` or listing `/users` -> DENIED.
3. **Shadow Field Injection**: Updating `/profiles/{uid}` with `{"isAdmin": true}` or `{"email": "x@y.com"}` -> DENIED by `hasOnly`.
4. **Daily Leaderboard Double-Submit / Overwrite**: Updating an existing `/dailyRuns/2026-11-29_uid` or submitting under another user's ID `2026-11-29_victim` -> DENIED.
5. **Showcase Overflow / Resource Poisoning**: Writing 4+ items into `showcaseRelics` or `equippedRelicIds`, or injecting a 2KB string into `lore` -> DENIED.
6. **Infinite Crafting Dust Exploit**: Updating `users/{uid}.craftingDust` by `+50000` in one write -> DENIED (`<= existing + 240`).
7. **Forged Stat Inflation**: Minting a `common` relic with `powerRating: 999` or `perkValue: 75` -> DENIED by `isValidRelicStatsForRarity`.
8. **ID Poisoning**: Creating `/relics/../../users/victim` or 200-char ID -> DENIED by `isValidId`.
9. **Spoofed Listing Stats**: Creating a `/listings/{id}` claiming `rarity: 'mythic'` for a `common` relic -> DENIED by `listingMatchesRelic`.
10. **Free Buy / Zero Debit**: Updating `/listings/{id}` to `'sold'` without atomic buyer shard debit and `/trades/{id}` creation -> DENIED.
11. **Double Escrow Payout**: Re-claiming a `/trades/{id}` receipt with `payoutClaimed: true` -> DENIED by terminal lock.
12. **Client Timestamp Forgery**: Creating/updating any document with backdated `createdAt` or `updatedAt != request.time` -> DENIED.
