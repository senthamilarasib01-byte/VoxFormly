// Phase 0 Security Verification Spec for VoxFormly Firestore Rules
// Verifies that all Dirty Dozen adversarial payloads are rejected with PERMISSION_DENIED.

export const DIRTY_DOZEN_CASES = [
  { name: 'Unauthenticated profile read', path: '/users/user123', op: 'get', auth: null, expected: 'PERMISSION_DENIED' },
  { name: 'Cross-user PII read', path: '/users/victimUid', op: 'get', auth: { uid: 'attackerUid', email_verified: true }, expected: 'PERMISSION_DENIED' },
  { name: 'Cross-user documents list', path: '/users/victimUid/documents', op: 'list', auth: { uid: 'attackerUid', email_verified: true }, expected: 'PERMISSION_DENIED' },
  { name: 'OwnerId spoofing on create', path: '/users/attackerUid/documents/doc1', op: 'create', auth: { uid: 'attackerUid', email_verified: true }, data: { ownerId: 'victimUid' }, expected: 'PERMISSION_DENIED' },
  { name: 'Unverified email write', path: '/users/user123', op: 'create', auth: { uid: 'user123', email_verified: false }, expected: 'PERMISSION_DENIED' },
  { name: 'Ghost field injection', path: '/users/user123', op: 'create', auth: { uid: 'user123', email_verified: true }, data: { isAdmin: true }, expected: 'PERMISSION_DENIED' },
  { name: 'Client timestamp forgery', path: '/users/user123/documents/doc1', op: 'create', auth: { uid: 'user123', email_verified: true }, data: { createdAt: '2020-01-01' }, expected: 'PERMISSION_DENIED' },
  { name: 'Immutable ownerId mutation', path: '/users/user123/applications/app1', op: 'update', auth: { uid: 'user123', email_verified: true }, data: { ownerId: 'otherUid' }, expected: 'PERMISSION_DENIED' },
  { name: 'ID poisoning (>128 chars)', path: `/users/user123/documents/${'a'.repeat(200)}`, op: 'create', auth: { uid: 'user123', email_verified: true }, expected: 'PERMISSION_DENIED' },
  { name: 'String size overflow', path: '/users/user123/documents/doc1', op: 'create', auth: { uid: 'user123', email_verified: true }, data: { name: 'x'.repeat(5000) }, expected: 'PERMISSION_DENIED' },
  { name: 'Invalid language enum', path: '/users/user123', op: 'create', auth: { uid: 'user123', email_verified: true }, data: { preferredLanguage: 'Klingon' }, expected: 'PERMISSION_DENIED' },
  { name: 'Terminal Approved status mutation', path: '/users/user123/applications/app1', op: 'update', auth: { uid: 'user123', email_verified: true }, existing: { status: 'Approved' }, data: { status: 'Drafting' }, expected: 'PERMISSION_DENIED' },
] as const;
