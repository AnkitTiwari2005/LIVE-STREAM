const IMAGE_EXT_RE = /\.(jpg|jpeg|png|webp)$/i;
const PROMOTABLE_LOCAL_AVATAR_RE = /^\/uploads\/(avatars\/([A-Za-z0-9_-]+)_[0-9a-f]{32}\.(jpg|jpeg|png|webp))$/i;
const LEGACY_IDENTITY_DOC_TYPES = new Set([
  'AADHAAR',
  'PAN_CARD',
  'PASSPORT',
  'DEGREE_CERTIFICATE',
]);

/**
 * Resolves the applicant's own portrait photograph storage key from `StreamerProfile.kycDocuments`.
 * Supports the explicit `'PHOTOGRAPH'` slot and safely disambiguates legacy 4-slot applications
 * where the photograph slot shared `'PAN_OR_CERTIFICATE'` alongside an identity/degree document.
 */
export function resolveKycPhotographKey(kycDocuments: any, userId: string): string | null {
  if (!kycDocuments || !userId) return null;
  const docs = Array.isArray(kycDocuments) ? kycDocuments : [kycDocuments];
  const expectedPrefix = `kyc/${userId}_`;

  const isOwnedImageKey = (rawKey: unknown): rawKey is string =>
    typeof rawKey === 'string' &&
    rawKey.startsWith(expectedPrefix) &&
    IMAGE_EXT_RE.test(rawKey);

  const explicitPhoto = docs.find(
    (d) => d?.documentType === 'PHOTOGRAPH' && isOwnedImageKey(d?.storageKey),
  );
  if (explicitPhoto) {
    return explicitPhoto.storageKey;
  }

  const hasCompanionIdentityOrDegreeDoc = docs.some((d) =>
    LEGACY_IDENTITY_DOC_TYPES.has(d?.documentType),
  );
  if (!hasCompanionIdentityOrDegreeDoc) {
    return null;
  }

  const legacyPhoto = docs.find(
    (d) => d?.documentType === 'PAN_OR_CERTIFICATE' && isOwnedImageKey(d?.storageKey),
  );
  return legacyPhoto ? legacyPhoto.storageKey : null;
}

/**
 * Returns true if KYC approval should populate `User.avatarUrl` from the applicant's uploaded KYC photo
 * (covers missing avatars and third-party Google OAuth avatars while preserving already-local/curated portraits).
 */
export function shouldPopulateAvatarFromKyc(currentAvatarUrl?: string | null): boolean {
  if (!currentAvatarUrl || typeof currentAvatarUrl !== 'string') return true;
  const trimmed = currentAvatarUrl.trim();
  if (!trimmed) return true;
  return !trimmed.startsWith('/uploads/avatars/') && !trimmed.startsWith('/images/');
}

/**
 * Extracts a local `avatars/<userId>_...` storage key from `/uploads/avatars/...` for deletion/rollback.
 */
export function extractLocalAvatarStorageKey(url?: string | null, expectedUserId?: string): string | null {
  if (!url || typeof url !== 'string') return null;
  const match = url.trim().match(PROMOTABLE_LOCAL_AVATAR_RE);
  if (!match) return null;
  if (expectedUserId && match[2] !== expectedUserId) return null;
  return match[1];
}
