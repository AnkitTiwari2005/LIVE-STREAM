const IMAGE_EXT_RE = /\.(jpg|jpeg|png|webp)$/i;
const PROMOTABLE_LOCAL_AVATAR_RE = /^\/uploads\/(avatars\/([A-Za-z0-9_-]+)_[0-9a-f]{32}\.(jpg|jpeg|png|webp))$/i;

/**
 * Checks whether a KYC document storageKey is a valid image belonging to the given userId.
 */
export function isOwnedKycImageKey(rawKey: unknown, userId: string): rawKey is string {
  if (typeof rawKey !== 'string' || !userId) return false;
  return rawKey.startsWith(`kyc/${userId}_`) && IMAGE_EXT_RE.test(rawKey);
}

/**
 * Automatically resolves ONLY an explicit `'PHOTOGRAPH'` slot from `StreamerProfile.kycDocuments`.
 * Legacy ambiguous slots (`PAN_OR_CERTIFICATE`, `AADHAAR`, etc.) are NEVER auto-promoted publicly
 * so government ID documents can never be exposed as profile avatars without explicit Admin inspection.
 */
export function resolveKycPhotographKey(kycDocuments: any, userId: string): string | null {
  if (!kycDocuments || !userId) return null;
  const docs = Array.isArray(kycDocuments) ? kycDocuments : [kycDocuments];

  const explicitPhoto = docs.find(
    (d) => d?.documentType === 'PHOTOGRAPH' && isOwnedKycImageKey(d?.storageKey, userId),
  );
  return explicitPhoto ? explicitPhoto.storageKey : null;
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
