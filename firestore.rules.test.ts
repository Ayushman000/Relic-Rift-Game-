import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
const blueprintPath = path.resolve(process.cwd(), 'firebase-blueprint.json');
const rulesText = fs.readFileSync(rulesPath, 'utf8');
const blueprint = JSON.parse(fs.readFileSync(blueprintPath, 'utf8')) as {
  firestore: Record<string, unknown>;
};

test('firestore.rules enforces default-deny catch-all and rules_version 2', () => {
  assert.match(rulesText, /rules_version\s*=\s*'2';/);
  assert.match(rulesText, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;\s*\}/);
});

test('every collection declared in firebase-blueprint.json has an explicit match block', () => {
  for (const collectionPath of Object.keys(blueprint.firestore)) {
    const normalized = collectionPath.replace(/^\//, '');
    assert.ok(
      rulesText.includes(`match /${normalized}`),
      `Missing match block for blueprint path: ${collectionPath}`
    );
  }
});

test('Dirty Dozen guards: PII isolation, verified email, ID regex, and shadow-field rejection', () => {
  // Pillar 6: private users collection forbids list and limits get to owner
  assert.match(rulesText, /match \/users\/\{userId\}[\s\S]*?allow get: if isValidId\(userId\) && isOwner\(userId\);/);
  assert.match(rulesText, /match \/users\/\{userId\}[\s\S]*?allow list: if false;/);

  // Verified email enforcement
  assert.match(rulesText, /request\.auth\.token\.email_verified == true/);

  // Strict ID poisoning guard
  assert.match(rulesText, /id\.matches\('\^\[a-zA-Z0-9_\\\\-\]\+\$'\)/);

  // Strict schema key allowlists on all 5 blueprints
  for (const helper of ['isValidUser', 'isValidLeaderboard', 'isValidRelic', 'isValidListing', 'isValidTrade']) {
    assert.ok(rulesText.includes(`function ${helper}(data)`), `Missing ${helper}`);
  }
});

test('Dirty Dozen guards: bounded shard progression, atomic escrow, and terminal state locks', () => {
  // Starter shards fixed at 250 and run reward delta capped at +2500
  assert.match(rulesText, /incoming\(\)\.shards == 250/);
  assert.match(rulesText, /incoming\(\)\.shards <= existing\(\)\.shards \+ 2500/);

  // Atomic listing lock & relic-to-listing parity
  assert.match(rulesText, /listingMatchesRelic\(incoming\(\)/);
  assert.match(rulesText, /existsAfter\(\/databases\/\$\(database\)\/documents\/listings\//);
  assert.match(rulesText, /existsAfter\(\/databases\/\$\(database\)\/documents\/trades\//);

  // Exact buyer debit and single-claim seller payout terminal lock
  assert.match(rulesText, /existing\(\)\.status == 'active'/);
  assert.match(rulesText, /existing\(\)\.payoutClaimed == false/);
  assert.match(rulesText, /getAfter\(\/databases\/\$\(database\)\/documents\/users\/\$\(request\.auth\.uid\)\)\.data\.shards == get\(\/databases\/\$\(database\)\/documents\/users\/\$\(request\.auth\.uid\)\)\.data\.shards - incoming\(\)\.price/);
  assert.match(rulesText, /request\.time/);
});

test('alert remediations: listing parity, daily server filtering, and purchase/relic bindings', () => {
  assert.match(rulesText, /listing\.affinity == relic\.affinity/);
  assert.match(rulesText, /listing\.lore == relic\.lore/);
  assert.match(rulesText, /listing\.activeEffect == relic\.activeEffect/);
  assert.match(rulesText, /listing\.curse == relic\.curse/);
  assert.match(rulesText, /getAfter\(\/databases\/\$\(database\)\/documents\/users\/\$\(request\.auth\.uid\)\)\.data\.lastClaimedTradeId == tradeId/);
  assert.match(rulesText, /incoming\(\)\.origin in \['drop', 'daily'\]/);
  assert.match(rulesText, /incoming\(\)\.craftingDust <= existing\(\)\.craftingDust/);
});
