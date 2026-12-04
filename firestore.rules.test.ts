/**
 * Security Rules Verification Specification for Elite CV
 * Verifies single verified-email admin authorization, private link revocation/expiration,
 * ownerUid binding integrity, strict adaptation quota integrity, and client space isolation.
 */
export const dirtyDozenCases = [
  { name: 'Legacy /admins write permanently blocked', path: '/admins/attacker', op: 'create', expected: 'PERMISSION_DENIED' },
  { name: 'Legacy /adminConfig write permanently blocked', path: '/adminConfig/status', op: 'create', expected: 'PERMISSION_DENIED' },
  { name: 'Non-admin blocked from /settings/adaptations write', path: '/settings/adaptations', op: 'update', expected: 'PERMISSION_DENIED' },
  { name: 'Unverified admin email blocked from settings write', path: '/settings/home', op: 'update', expected: 'PERMISSION_DENIED' },
  { name: 'Unfiltered privateLinks list blocked for non-admin', path: '/privateLinks', op: 'list', expected: 'PERMISSION_DENIED' },
  { name: 'Client cannot self-unlock private link', path: '/privateLinks/validToken12345678901234567890', op: 'update', expected: 'PERMISSION_DENIED' },
  { name: 'Client cannot overwrite existing ownerUid on private link', path: '/privateLinks/validToken12345678901234567890', op: 'update', expected: 'PERMISSION_DENIED' },
  { name: 'Revoked or expired private link get blocked for non-admin', path: '/privateLinks/revokedToken1234567890123456', op: 'get', expected: 'PERMISSION_DENIED' },
  { name: 'Client cannot increase adaptationsRemaining on userCvs', path: '/userCvs/cv1', op: 'update', expected: 'PERMISSION_DENIED' },
  { name: 'Client cannot set unlimitedAdaptations=true on userCvs', path: '/userCvs/cv1', op: 'update', expected: 'PERMISSION_DENIED' },
  { name: 'Client cannot create userCv with inflated adaptationsRemaining', path: '/userCvs/cv1', op: 'create', expected: 'PERMISSION_DENIED' },
  { name: 'User B cannot read User A adaptedOffers or interviewSessions', path: '/users/userA/adaptedOffers/offer1', op: 'get', expected: 'PERMISSION_DENIED' },
  { name: 'Visitor cannot modify /stats/public counter', path: '/stats/public', op: 'update', expected: 'PERMISSION_DENIED' },
  { name: 'Signed-in non-admin cannot create /stats/public counter', path: '/stats/public', op: 'create', expected: 'PERMISSION_DENIED' },
  { name: 'Visitor cannot list /stats collection', path: '/stats', op: 'list', expected: 'PERMISSION_DENIED' },
  { name: 'Non-admin cannot read or list /clients PII', path: '/clients/pl_sample', op: 'get', expected: 'PERMISSION_DENIED' },
  { name: 'Non-admin cannot write /clients', path: '/clients/pl_sample', op: 'create', expected: 'PERMISSION_DENIED' },
  { name: 'Client cannot set countedInStats=true on userCvs', path: '/userCvs/cv1', op: 'update', expected: 'PERMISSION_DENIED' },
];
