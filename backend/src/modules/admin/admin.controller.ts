import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Body,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AdminService } from './admin.service';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { UserRole, UserStatus } from '@prisma/client';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import {
  UpdateUserStatusDto,
  CreateCategoryDto,
  UpdateCategoryDto,
  AddWordFilterDto,
  UpdateStaticPageDto,
  UpdateBannerDto,
  ToggleSpecialBadgeDto,
  ToggleVerifiedBadgeDto,
  RecordPayoutDto,
  ReviewAvatarRequestDto,
  PromoteKycPhotoDto,
} from './dto/admin.dto';

@ApiTags('Admin Panel')
@Roles(UserRole.ADMIN)
@Controller('admin')
export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  @Get('dashboard')
  @ApiOperation({ summary: 'Admin KPI Overview statistics (FR-M1)' })
  async getDashboard() {
    return this.adminService.getDashboardOverview();
  }

  @Get('users')
  @ApiOperation({ summary: 'Search and view users (FR-M3)' })
  async getUsers(
    @Query('query') query?: string,
    @Query('role') role?: UserRole,
    @Query('status') status?: UserStatus,
  ) {
    return this.adminService.searchUsers(query, role, status);
  }

  @Patch('users/:id/status')
  @ApiOperation({ summary: 'Suspend, ban, or restore user (FR-A6, FR-M3)' })
  async updateUserStatus(
    @Param('id') userId: string,
    @CurrentUser('id') adminId: string,
    @CurrentUser('email') adminEmail: string,
    @Body() dto: UpdateUserStatusDto,
  ) {
    return this.adminService.updateUserStatus(userId, dto.status, adminId, adminEmail, dto.reason);
  }

  @Get('streams/live')
  @ApiOperation({ summary: 'Monitor active live streams (FR-M4)' })
  async getLiveStreams() {
    return this.adminService.getLiveStreamsMonitor();
  }

  @Post('streams/:id/force-end')
  @ApiOperation({ summary: 'Emergency kill switch: force end any live stream (FR-M4, FR-R3)' })
  async forceEndStream(
    @Param('id') streamId: string,
    @CurrentUser('id') adminId: string,
    @CurrentUser('email') adminEmail: string,
  ) {
    return this.adminService.forceEndStream(streamId, adminId, adminEmail);
  }

  @Get('audit-logs')
  @ApiOperation({ summary: 'View immutable audit trail of all moderation and admin actions (FR-R4)' })
  async getAuditLogs(@Query('limit') limit?: number) {
    const n = Math.floor(Number(limit));
    return this.adminService.getAuditLogs(Number.isFinite(n) && n >= 1 ? Math.min(n, 500) : 100);
  }

  // --- Categories (FR-M6) ---
  @Public()
  @Get('categories')
  @ApiOperation({ summary: 'Get list of stream categories' })
  async getCategories() {
    return this.adminService.getCategories();
  }

  @Post('categories')
  @ApiOperation({ summary: 'Create new stream category (FR-M6)' })
  async createCategory(@Body() dto: CreateCategoryDto) {
    return this.adminService.createCategory(dto.name, dto.slug, dto.displayOrder);
  }

  @Patch('categories/:id')
  @ApiOperation({ summary: 'Update stream category order or active status (FR-M6)' })
  async updateCategory(
    @Param('id') id: string,
    @Body() dto: UpdateCategoryDto,
  ) {
    return this.adminService.updateCategory(id, dto.name, dto.displayOrder, dto.isActive);
  }

  @Delete('categories/:id')
  @ApiOperation({ summary: 'Delete a stream category if no streams are linked' })
  async deleteCategory(
    @Param('id') id: string,
    @CurrentUser('id') adminId: string,
    @CurrentUser('email') adminEmail: string,
  ) {
    return this.adminService.deleteCategory(id, adminId, adminEmail);
  }

  // --- Prohibited Words (FR-M6) ---
  @Get('word-filters')
  @ApiOperation({ summary: 'Get list of prohibited chat words' })
  async getWordFilters() {
    return this.adminService.getWordFilters();
  }

  @Post('word-filters')
  @ApiOperation({ summary: 'Add prohibited word to filter list' })
  async addWordFilter(@Body() dto: AddWordFilterDto) {
    return this.adminService.addWordFilter(dto.word, dto.severity);
  }

  @Delete('word-filters/:id')
  @ApiOperation({ summary: 'Remove word from filter list' })
  async removeWordFilter(@Param('id') id: string) {
    return this.adminService.removeWordFilter(id);
  }

  // --- Static Pages CMS (FR-M7, FR-X1) ---
  @Public()
  @Get('pages/:slug')
  @ApiOperation({ summary: 'Get CMS content for static page (terms, privacy, refund, about, grievance)' })
  async getStaticPage(@Param('slug') slug: string) {
    return this.adminService.getStaticPage(slug);
  }

  @Patch('pages/:slug')
  @ApiOperation({ summary: 'Update CMS static page content (FR-M7)' })
  async updateStaticPage(
    @Param('slug') slug: string,
    @Body() dto: UpdateStaticPageDto,
  ) {
    return this.adminService.updateStaticPage(slug, dto.title, dto.contentHtml);
  }

  // --- Occasion Announcement Banner (FR-M7) ---
  @Public()
  @Get('banner')
  @ApiOperation({ summary: 'Get active occasion announcement banner config' })
  async getBanner() {
    return this.adminService.getBannerConfig();
  }

  @Patch('banner')
  @ApiOperation({ summary: 'Update occasion announcement banner config (Admin only)' })
  async updateBanner(@Body() dto: UpdateBannerDto) {
    return this.adminService.updateBannerConfig(dto);
  }

  // --- Pandit Management & Special Badges ---
  @Get('pandits')
  @ApiOperation({ summary: 'Get list of all verified & applicant pandits with badges and metrics' })
  async getPandits() {
    return this.adminService.getPanditsList();
  }

  @Patch('pandits/:id/special-badge')
  @ApiOperation({ summary: 'Grant or revoke special Vedic honors badge (Acharya Ratna)' })
  async toggleSpecialBadge(
    @Param('id') profileId: string,
    @CurrentUser('id') adminId: string,
    @CurrentUser('email') adminEmail: string,
    @Body() dto: ToggleSpecialBadgeDto,
  ) {
    return this.adminService.toggleSpecialBadge(
      profileId,
      dto.hasSpecialBadge,
      dto.specialBadgeTitle,
      adminId,
      adminEmail,
    );
  }

  @Patch('pandits/:id/verified-badge')
  @ApiOperation({ summary: 'Toggle verified KYC badge on a pandit profile' })
  async toggleVerifiedBadge(
    @Param('id') profileId: string,
    @CurrentUser('id') adminId: string,
    @CurrentUser('email') adminEmail: string,
    @Body() dto: ToggleVerifiedBadgeDto,
  ) {
    return this.adminService.toggleVerifiedBadge(
      profileId,
      dto.isVerifiedBadge,
      adminId,
      adminEmail,
    );
  }

  // --- Dakshina Offerings Oversight ---
  @Get('bookings')
  @ApiOperation({ summary: 'List and search dakshina offering records (DakshinaOffering table). Devotee email is masked by default for privacy.' })
  async getPoojaBookings(
    @Query('status') status?: string,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
  ) {
    return this.adminService.getPoojaBookings(
      status,
      page ? Number(page) : 1,
      limit ? Number(limit) : 50,
    );
  }

  // --- Pandit Dakshina Payout Ledger ---
  @Get('dakshina-ledger')
  @ApiOperation({ summary: 'Financial settlement view of accumulated Dakshina per pandit (earned vs paid vs due)' })
  async getDakshinaLedger() {
    return this.adminService.getDakshinaLedger();
  }

  // --- Payout Settlement ---
  @Post('payouts')
  @ApiOperation({ summary: 'Record a manual payout settlement to a pandit (creates AuditLog row)' })
  async recordPayout(
    @Body() dto: RecordPayoutDto,
    @CurrentUser('id') adminId: string,
    @CurrentUser('email') adminEmail: string,
  ) {
    return this.adminService.recordPayout(
      dto.streamerId,
      dto.coins,
      dto.periodTo,
      dto.reference,
      adminId,
      adminEmail,
      dto.periodFrom,
      dto.method,
      dto.note,
    );
  }

  @Get('payouts/:streamerId')
  @ApiOperation({ summary: 'List all recorded payouts for a specific pandit' })
  async getPanditPayouts(@Param('streamerId') streamerId: string) {
    return this.adminService.getPanditPayouts(streamerId);
  }

  // --- Admin Coin Purchases & Complete Wallet Ledger ---
  @Get('coin-purchases')
  @ApiOperation({ summary: 'List coin recharge orders (WalletTopupOrder) with INR totals, statuses, and Razorpay IDs' })
  async getCoinPurchases(
    @Query('status') status?: string,
    @Query('query') query?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
  ) {
    return this.adminService.getCoinPurchases({
      status,
      query,
      from,
      to,
      page: page ? Number(page) : 1,
      limit: limit ? Number(limit) : 50,
    });
  }

  @Get('coin-transactions')
  @ApiOperation({ summary: 'List all double-entry wallet ledger movements (top-ups, bonuses, watch-time debits, dakshina, refunds)' })
  async getCoinTransactions(
    @Query('type') type?: string,
    @Query('category') category?: string,
    @Query('userId') userId?: string,
    @Query('query') query?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
  ) {
    return this.adminService.getCoinTransactions({
      type,
      category,
      userId,
      query,
      from,
      to,
      page: page ? Number(page) : 1,
      limit: limit ? Number(limit) : 50,
    });
  }

  // --- Pandit Account Deletion Requests ---
  @Get('deletion-requests')
  @ApiOperation({ summary: 'List pending pandit account deletion requests with payout settlement status' })
  async getPendingDeletionRequests() {
    return this.adminService.getPendingDeletionRequests();
  }

  @Post('deletion-requests/:userId/approve')
  @ApiOperation({ summary: 'Approve pandit account deletion once all payout dues (dueCoins === 0) are settled' })
  async approvePanditDeletion(
    @Param('userId') userId: string,
    @CurrentUser('id') adminId: string,
    @CurrentUser('email') adminEmail: string,
  ) {
    return this.adminService.approvePanditDeletion(userId, adminId, adminEmail);
  }

  @Post('deletion-requests/:userId/reject')
  @ApiOperation({ summary: 'Cancel/restore a pending account deletion request back to ACTIVE' })
  async rejectPanditDeletion(
    @Param('userId') userId: string,
    @CurrentUser('id') adminId: string,
    @CurrentUser('email') adminEmail: string,
    @Body('reason') reason?: string,
  ) {
    return this.adminService.rejectPanditDeletion(userId, adminId, adminEmail, reason);
  }

  // --- Pandit Profile Photo Change Approvals & KYC Avatar Sync ---
  @Get('avatar-requests')
  @ApiOperation({ summary: 'List Pandit profile photo change requests for Admin review' })
  async getAvatarRequests(@Query('status') status?: string) {
    return this.adminService.getAvatarRequests(status);
  }

  @Patch('avatar-requests/:id')
  @ApiOperation({ summary: 'Approve or reject a Pandit profile photo change request' })
  async reviewAvatarRequest(
    @Param('id') id: string,
    @CurrentUser('id') adminId: string,
    @CurrentUser('email') adminEmail: string,
    @Body() dto: ReviewAvatarRequestDto,
  ) {
    return this.adminService.reviewAvatarRequest(id, adminId, adminEmail, dto);
  }

  @Post('pandits/sync-kyc-avatars')
  @ApiOperation({ summary: 'Backfill missing Pandit profile photos from explicit PHOTOGRAPH KYC entries' })
  async syncApprovedPanditAvatars(
    @CurrentUser('id') adminId: string,
    @CurrentUser('email') adminEmail: string,
  ) {
    return this.adminService.syncApprovedPanditAvatars(adminId, adminEmail);
  }

  @Post('pandits/:id/promote-kyc-photo')
  @ApiOperation({ summary: 'Explicitly promote an Admin-verified KYC image file as a Pandit profile photo' })
  async promotePanditKycPhoto(
    @Param('id') profileId: string,
    @CurrentUser('id') adminId: string,
    @CurrentUser('email') adminEmail: string,
    @Body() dto: PromoteKycPhotoDto,
  ) {
    return this.adminService.promotePanditKycPhoto(profileId, dto.storageKey, adminId, adminEmail);
  }
}
