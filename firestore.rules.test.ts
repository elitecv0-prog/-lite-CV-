/**
 * Security Rules Verification Specification for Elite CV
 * Verifies single verified-email admin authorization and isolation rules.
 */
export const dirtyDozenCases = [
  { name: 'Legacy /admins write permanently blocked', path: '/admins/attacker', op: 'create', expected: 'PERMISSION_DENIED' },
  { name: 'Legacy /adminConfig write permanently blocked', path: '/adminConfig/status', op: 'create', expected: 'PERMISSION_DENIED' },
  { name: 'Non-admin email blocked from offers write', path: '/offers/offer1', op: 'create', expected: 'PERMISSION_DENIED' },
  { name: 'Unverified admin email blocked from settings write', path: '/settings/home', op: 'update', expected: 'PERMISSION_DENIED' },
  { name: 'Private links list blocked for non-admin', path: '/privateLinks', op: 'list', expected: 'PERMISSION_DENIED' },
  { name: 'Client cannot self-unlock private link', path: '/privateLinks/validToken12345678901234567890', op: 'update', expected: 'PERMISSION_DENIED' },
  { name: 'Unlocked files blocked while status is locked', path: '/privateLinks/validToken12345678901234567890/unlockedFiles/pdf', op: 'get', expected: 'PERMISSION_DENIED' },
  { name: 'Client cannot alter priceLabel on private link', path: '/privateLinks/validToken12345678901234567890', op: 'update', expected: 'PERMISSION_DENIED' },
  { name: 'Cross-user CV read denied', path: '/userCvs/userB_cv', op: 'get', expected: 'PERMISSION_DENIED' },
  { name: 'Spoofed userId on userCvs create denied', path: '/userCvs/cv1', op: 'create', expected: 'PERMISSION_DENIED' },
  { name: 'Client cannot self-unlock userCv', path: '/userCvs/cv1', op: 'update', expected: 'PERMISSION_DENIED' },
  { name: 'Short/invalid private token rejected', path: '/privateLinks/short', op: 'get', expected: 'PERMISSION_DENIED' },
];
