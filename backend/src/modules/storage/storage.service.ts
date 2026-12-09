import { Injectable, Logger, BadRequestException, PayloadTooLargeException } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import { ensureWritableStorageDir, resolveStorageDirs } from '../../common/storage-paths.util';

export const ALLOWED_FOLDERS = ['media', 'avatars', 'avatar-pending', 'thumbnails', 'kyc'] as const;
export type AllowedFolder = typeof ALLOWED_FOLDERS[number];

export const MAX_FILES_PER_USER_PER_FOLDER: Record<string, number> = {
  media: 50,
  avatars: 10,
  'avatar-pending': 10,
  thumbnails: 50,
  kyc: 10,
};

export const KEY_RE = /^(media|avatars|avatar-pending|thumbnails|kyc)\/([A-Za-z0-9_-]+)_[0-9a-f]{32}\.(jpg|jpeg|png|webp|pdf)$/;
const PRIVATE_PROMOTABLE_IMAGE_RE = /^(kyc|avatar-pending)\/([A-Za-z0-9_-]+)_[0-9a-f]{32}\.(jpg|jpeg|png|webp)$/i;
const PUBLIC_AVATAR_URL_RE = /^\/uploads\/(avatars\/([A-Za-z0-9_-]+)_[0-9a-f]{32}\.(jpg|jpeg|png|webp))$/i;

const ALLOWED_CONTENT_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
]);

const ALLOWED_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.pdf']);
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name);
  private readonly uploadDir: string;
  private readonly privateKycDir: string;
  private readonly privatePendingAvatarDir: string;

  constructor() {
    const fallbackUploadDir = path.join(process.cwd(), 'public', 'uploads');
    const fallbackKycDir = path.join(process.cwd(), 'storage', 'kyc');
    const fallbackPendingAvatarDir = path.join(process.cwd(), 'storage', 'avatar-pending');
    const resolved = resolveStorageDirs(process.cwd(), process.env);

    this.uploadDir = ensureWritableStorageDir(resolved.uploadDir, fallbackUploadDir, this.logger);
    this.privateKycDir = ensureWritableStorageDir(resolved.privateKycDir, fallbackKycDir, this.logger);
    this.privatePendingAvatarDir = ensureWritableStorageDir(
      resolved.privatePendingAvatarDir,
      fallbackPendingAvatarDir,
      this.logger,
    );
  }

  private getFolderDirectory(folder: string): string {
    if (folder === 'kyc') return this.privateKycDir;
    if (folder === 'avatar-pending') return this.privatePendingAvatarDir;
    return path.join(this.uploadDir, folder);
  }

  private resolveStorageTarget(storageKey: string): {
    safeKey: string;
    folder: string;
    baseDir: string;
    targetPath: string;
  } {
    const safeKey = storageKey.replace(/\\/g, '/').replace(/\.\./g, '').replace(/^\/+/, '');
    const folder = safeKey.split('/')[0] || '';
    const isKyc = safeKey.startsWith('kyc/');
    const isPendingAvatar = safeKey.startsWith('avatar-pending/');
    const baseDir = isKyc
      ? this.privateKycDir
      : isPendingAvatar
        ? this.privatePendingAvatarDir
        : this.uploadDir;
    const relativeKey = isKyc
      ? safeKey.slice('kyc/'.length)
      : isPendingAvatar
        ? safeKey.slice('avatar-pending/'.length)
        : safeKey;
    const targetPath = path.resolve(baseDir, relativeKey);

    if (!targetPath.startsWith(baseDir + path.sep)) {
      throw new BadRequestException('Invalid storage key traversal');
    }

    return { safeKey, folder, baseDir, targetPath };
  }

  private buildPublicOrProtectedUrl(folder: string, safeKey: string): string {
    if (folder === 'kyc') {
      return `/api/v1/storage/kyc-document?key=${encodeURIComponent(safeKey)}`;
    }
    if (folder === 'avatar-pending') {
      return `/api/v1/storage/pending-avatar?key=${encodeURIComponent(safeKey)}`;
    }
    return `/uploads/${safeKey}`;
  }

  private validateMagicBytes(ext: string, buffer: Buffer): void {
    const isPdf = buffer.length >= 4 && buffer[0] === 0x25 && buffer[1] === 0x50 && buffer[2] === 0x44 && buffer[3] === 0x46;
    const isJpeg = buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    const isPng = buffer.length >= 4 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
    const isWebp = buffer.length >= 12 && buffer.toString('utf8', 0, 4) === 'RIFF' && buffer.toString('utf8', 8, 12) === 'WEBP';

    if (ext === '.pdf' && !isPdf) {
      throw new BadRequestException('File extension .pdf does not match file content (expected PDF)');
    }
    if ((ext === '.jpg' || ext === '.jpeg') && !isJpeg) {
      throw new BadRequestException('File extension does not match file content (expected JPEG)');
    }
    if (ext === '.png' && !isPng) {
      throw new BadRequestException('File extension .png does not match file content (expected PNG)');
    }
    if (ext === '.webp' && !isWebp) {
      throw new BadRequestException('File extension .webp does not match file content (expected WEBP)');
    }
  }

  /**
   * Check user upload quota per folder to prevent disk exhaustion attacks (N3)
   */
  checkUserFolderQuota(folder: string, userId: string): void {
    const max = MAX_FILES_PER_USER_PER_FOLDER[folder] || 50;
    const folderDir = this.getFolderDirectory(folder);
    if (!fs.existsSync(folderDir)) return;

    const userPrefix = `${userId}_`;
    const existingFiles = fs.readdirSync(folderDir).filter((file) => file.startsWith(userPrefix));
    if (existingFiles.length >= max) {
      throw new BadRequestException(
        `Upload quota exceeded for folder '${folder}' (maximum ${max} files allowed)`,
      );
    }
  }

  /**
   * Generates a signed or direct upload token and target URL for authenticated media assets (C-07, B-06, N3)
   */
  async getPresignedUploadUrl(filename: string, contentType: string, folder = 'media', userId?: string) {
    const safeFolder = (folder || 'media').trim().toLowerCase();
    if (!ALLOWED_FOLDERS.includes(safeFolder as AllowedFolder)) {
      throw new BadRequestException(
        `Disallowed upload folder: ${folder}. Allowed folders: ${ALLOWED_FOLDERS.join(', ')}`,
      );
    }

    const normalizedContentType = contentType.toLowerCase();
    if (!ALLOWED_CONTENT_TYPES.has(normalizedContentType)) {
      throw new BadRequestException(
        `Disallowed file type: ${contentType}. Allowed types: JPEG, PNG, WEBP, PDF.`,
      );
    }

    const rawExt = path.extname(filename).toLowerCase();
    if (safeFolder !== 'kyc' && (rawExt === '.pdf' || normalizedContentType === 'application/pdf')) {
      throw new BadRequestException('PDF documents are only permitted in the kyc folder');
    }

    const ext = ALLOWED_EXTENSIONS.has(rawExt) ? rawExt : '.jpg';

    if (userId) {
      this.checkUserFolderQuota(safeFolder, userId);
    }

    const uniqueId = crypto.randomBytes(16).toString('hex');
    const userPrefix = userId ? `${userId}_` : '';
    const storageKey = `${safeFolder}/${userPrefix}${uniqueId}${ext}`;

    const uploadUrl = `/api/v1/storage/upload?key=${encodeURIComponent(storageKey)}`;
    const publicUrl = this.buildPublicOrProtectedUrl(safeFolder, storageKey);

    return {
      storageKey,
      uploadUrl,
      publicUrl,
      method: 'PUT',
      headers: {
        'Content-Type': contentType,
      },
    };
  }

  /**
   * Save uploaded file stream directly to disk storage with path traversal & magic byte verification
   */
  async saveFile(storageKey: string, buffer: Buffer): Promise<string> {
    if (buffer.length > MAX_UPLOAD_BYTES) {
      throw new PayloadTooLargeException('File size exceeds the 10 MB limit');
    }

    // Strict key format validation (N3)
    const match = storageKey.match(KEY_RE);
    if (!match) {
      throw new BadRequestException('Invalid storage key format');
    }
    const [_, folder, ownerId] = match;

    // Enforce quota at save time
    this.checkUserFolderQuota(folder, ownerId);

    // Verify magic bytes and strict agreement with extension (N3)
    const ext = path.extname(storageKey).toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(ext)) {
      throw new BadRequestException('Disallowed file extension');
    }
    if (ext === '.pdf' && folder !== 'kyc') {
      throw new BadRequestException('PDF documents are only permitted in the kyc folder');
    }

    this.validateMagicBytes(ext, buffer);

    const { safeKey, baseDir, targetPath } = this.resolveStorageTarget(storageKey);

    // B-06: Prevent overwriting existing stored files
    if (fs.existsSync(targetPath)) {
      throw new BadRequestException('Target storage key already exists');
    }

    const targetDir = path.dirname(targetPath);
    if (!fs.existsSync(targetDir)) {
      fs.mkdirSync(targetDir, { recursive: true });
    }

    await fs.promises.writeFile(targetPath, buffer);
    this.logger.log(
      `File saved securely: ${safeKey} (${buffer.length} bytes) to ${baseDir === this.uploadDir ? 'public uploads' : `private ${folder}`}`,
    );

    return this.buildPublicOrProtectedUrl(folder, safeKey);
  }

  /**
   * Securely delete a file from storage (N-06)
   */
  async deleteFile(storageKey: string): Promise<boolean> {
    try {
      const { safeKey, targetPath } = this.resolveStorageTarget(storageKey);
      if (fs.existsSync(targetPath)) {
        await fs.promises.unlink(targetPath);
        this.logger.log(`Deleted file securely: ${safeKey}`);
        return true;
      }
    } catch (err: any) {
      this.logger.warn(`Failed to delete file [${storageKey}]: ${err.message}`);
    }
    return false;
  }

  private resolvePrivateFile(storageKey: string, expectedFolder: 'kyc' | 'avatar-pending'): { filePath: string; contentType: string } {
    const safeKey = storageKey.replace(/\\/g, '/').replace(/\.\./g, '').replace(/^\/+/, '');
    if (!safeKey.startsWith(`${expectedFolder}/`)) {
      throw new BadRequestException('Document not found or invalid path');
    }
    const baseDir = expectedFolder === 'kyc' ? this.privateKycDir : this.privatePendingAvatarDir;
    const relativeKey = safeKey.slice(`${expectedFolder}/`.length);
    const targetPath = path.resolve(baseDir, relativeKey);

    if (!targetPath.startsWith(baseDir + path.sep) || !fs.existsSync(targetPath)) {
      throw new BadRequestException('Document not found or invalid path');
    }

    const ext = path.extname(targetPath).toLowerCase();
    let contentType = 'application/octet-stream';
    if (ext === '.pdf' && expectedFolder === 'kyc') contentType = 'application/pdf';
    else if (ext === '.jpg' || ext === '.jpeg') contentType = 'image/jpeg';
    else if (ext === '.png') contentType = 'image/png';
    else if (ext === '.webp') contentType = 'image/webp';

    return { filePath: targetPath, contentType };
  }

  /**
   * Retrieve a private KYC document with strict boundary check (B-06)
   */
  getKycFile(storageKey: string): { filePath: string; contentType: string } {
    return this.resolvePrivateFile(storageKey, 'kyc');
  }

  /**
   * Retrieve a private pending avatar image with strict boundary check
   */
  getPendingAvatarFile(storageKey: string): { filePath: string; contentType: string } {
    return this.resolvePrivateFile(storageKey, 'avatar-pending');
  }

  /**
   * Promotes a validated private image from `kyc/` or `avatar-pending/` into public `avatars/`,
   * re-verifying ownership and binary magic bytes before publishing. Returns null if the source file is missing.
   */
  async promotePrivateImageToPublicAvatar(
    storageKey: string,
    expectedFolder: 'kyc' | 'avatar-pending',
    userId: string,
  ): Promise<{ storageKey: string; publicUrl: string } | null> {
    const match = storageKey.match(PRIVATE_PROMOTABLE_IMAGE_RE);
    if (!match) {
      throw new BadRequestException('Invalid private photo storage key');
    }
    const [, folder, ownerId, ext] = match;
    if (folder.toLowerCase() !== expectedFolder || ownerId !== userId) {
      throw new BadRequestException('Storage key folder or owner mismatch');
    }

    const { targetPath: sourcePath } = this.resolveStorageTarget(storageKey);
    if (!fs.existsSync(sourcePath)) {
      return null;
    }

    const buffer = await fs.promises.readFile(sourcePath);
    const normalizedExt = `.${ext.toLowerCase()}`;
    this.validateMagicBytes(normalizedExt, buffer);

    const uniqueId = crypto.randomBytes(16).toString('hex');
    const destKey = `avatars/${userId}_${uniqueId}${normalizedExt}`;
    const destPath = path.resolve(this.uploadDir, destKey);
    if (!destPath.startsWith(this.uploadDir + path.sep)) {
      throw new BadRequestException('Invalid destination avatar path');
    }

    const destDir = path.dirname(destPath);
    if (!fs.existsSync(destDir)) {
      fs.mkdirSync(destDir, { recursive: true });
    }

    await fs.promises.writeFile(destPath, buffer);
    this.logger.log(`Promoted private image [${storageKey}] to public avatar [${destKey}]`);
    return {
      storageKey: destKey,
      publicUrl: `/uploads/${destKey}`,
    };
  }

  /**
   * Extracts a local `avatars/<userId>_...` storage key from a public `/uploads/avatars/...` URL.
   * Returns null for external URLs or curated static `/images/...` paths.
   */
  avatarUrlToStorageKey(url?: string | null, expectedUserId?: string): string | null {
    if (!url || typeof url !== 'string') return null;
    const match = url.trim().match(PUBLIC_AVATAR_URL_RE);
    if (!match) return null;
    if (expectedUserId && match[2] !== expectedUserId) return null;
    return match[1];
  }

  /**
   * Deletes orphaned files under `uploads/avatars/` whose `/uploads/avatars/...` public URL
   * is no longer referenced by any user's active `avatarUrl`. Prevents leaked or superseded avatars
   * from lingering on public disk.
   */
  async purgeUnreferencedPublicAvatars(activeAvatarUrls: Set<string>): Promise<number> {
    const avatarsDir = path.join(this.uploadDir, 'avatars');
    if (!fs.existsSync(avatarsDir)) return 0;

    let deletedCount = 0;
    const files = await fs.promises.readdir(avatarsDir).catch(() => [] as string[]);
    for (const file of files) {
      if (!/^[A-Za-z0-9_-]+_[0-9a-f]{32}\.(jpg|jpeg|png|webp)$/i.test(file)) {
        continue;
      }
      const publicUrl = `/uploads/avatars/${file}`;
      if (activeAvatarUrls.has(publicUrl)) {
        continue;
      }
      const targetPath = path.resolve(avatarsDir, file);
      if (targetPath.startsWith(avatarsDir + path.sep) && fs.existsSync(targetPath)) {
        try {
          await fs.promises.unlink(targetPath);
          deletedCount++;
          this.logger.log(`Purged unreferenced public avatar file: avatars/${file}`);
        } catch (err: any) {
          this.logger.warn(`Failed purging unreferenced avatar [${file}]: ${err?.message || err}`);
        }
      }
    }
    return deletedCount;
  }
}
