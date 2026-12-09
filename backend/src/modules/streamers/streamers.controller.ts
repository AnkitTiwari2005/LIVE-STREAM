import {
  Controller,
  Post,
  Body,
  Get,
  Param,
  Patch,
  UseGuards,
  Delete,
  Header,
} from '@nestjs/common';
import { StreamersService } from './streamers.service';
import { ApplyStreamerDto, RequestAvatarChangeDto, ReviewKycDto } from './dto/apply-streamer.dto';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { UserRole } from '@prisma/client';
import { ApiTags, ApiOperation } from '@nestjs/swagger';

@ApiTags('Streamers')
@Controller('streamers')
export class StreamersController {
  constructor(private readonly streamersService: StreamersService) {}

  @Get('me')
  @Header('Cache-Control', 'no-store, no-cache, must-revalidate, private')
  @Header('Pragma', 'no-cache')
  @ApiOperation({ summary: 'Retrieve current authenticated applicant/streamer profile and KYC status (B-15)' })
  async getMyProfile(@CurrentUser('id') userId: string) {
    return this.streamersService.getMyProfile(userId);
  }

  @Get('me/avatar-request')
  @Header('Cache-Control', 'no-store, no-cache, must-revalidate, private')
  @Header('Pragma', 'no-cache')
  @ApiOperation({ summary: 'Retrieve current Pandit profile photo and Admin approval request status' })
  async getMyAvatarRequest(@CurrentUser('id') userId: string) {
    return this.streamersService.getMyAvatarRequest(userId);
  }

  @Post('me/avatar-request')
  @ApiOperation({ summary: 'Submit a privately staged Pandit profile photo for Admin approval' })
  async requestAvatarChange(
    @CurrentUser('id') userId: string,
    @Body() dto: RequestAvatarChangeDto,
  ) {
    return this.streamersService.requestAvatarChange(userId, dto.storageKey);
  }

  @Delete('me/avatar-request')
  @ApiOperation({ summary: 'Withdraw any pending profile photo approval request and delete staged file' })
  async cancelMyAvatarRequest(@CurrentUser('id') userId: string) {
    return this.streamersService.cancelMyAvatarRequest(userId);
  }

  @Public()
  @Get('public')
  @Header('Cache-Control', 'public, max-age=15, stale-while-revalidate=30')
  @ApiOperation({ summary: 'List KYC-approved public Pandit profiles with redacted bio PII' })
  async getPublicPandits() {
    return this.streamersService.getPublicPandits();
  }

  @Public()
  @Get('featured-avatars')
  @Header('Cache-Control', 'public, max-age=60')
  @ApiOperation({ summary: 'Public map of approved Pandit slugs to their current approved avatarUrl' })
  async getFeaturedAvatars() {
    return this.streamersService.getPublicFeaturedAvatars();
  }

  @Post('apply')
  @ApiOperation({ summary: 'Submit streamer KYC profile application (FR-S1)' })
  async apply(@CurrentUser('id') userId: string, @Body() dto: ApplyStreamerDto) {
    return this.streamersService.apply(userId, dto);
  }

  @Roles(UserRole.STREAMER, UserRole.ADMIN)
  @Get('earnings')
  @Header('Cache-Control', 'no-store, no-cache, must-revalidate, private')
  @ApiOperation({ summary: 'Get streamer earnings ledger, watch-time coins, and Dakshina performance (B-13)' })
  async getEarnings(@CurrentUser() user: any) {
    return this.streamersService.getStreamerEarnings(user.id, user.role);
  }

  @Roles(UserRole.STREAMER, UserRole.ADMIN)
  @Get('streams/:id/earnings')
  @Header('Cache-Control', 'no-store, no-cache, must-revalidate, private')
  @ApiOperation({ summary: 'Get real-time coin earnings for a specific stream (streamer or admin only)' })
  async getStreamEarnings(@Param('id') streamId: string, @CurrentUser() user: any) {
    return this.streamersService.getStreamEarnings(streamId, user.id, user.role);
  }

  @Roles(UserRole.ADMIN)
  @Get('admin/applications')
  @ApiOperation({ summary: 'Admin queue of pending streamer applications (FR-S2, FR-M2)' })
  async getPendingApplications() {
    return this.streamersService.getPendingApplications();
  }

  @Roles(UserRole.ADMIN)
  @Patch('admin/applications/:id')
  @ApiOperation({ summary: 'Admin approve, reject, or request more info on streamer (FR-S2)' })
  async reviewKyc(
    @Param('id') profileId: string,
    @CurrentUser('id') adminId: string,
    @CurrentUser('email') adminEmail: string,
    @Body() dto: ReviewKycDto,
  ) {
    return this.streamersService.reviewKyc(profileId, adminId, adminEmail, dto);
  }

  @Public()
  @Get('profile/:id')
  @ApiOperation({ summary: 'View public streamer profile with verified badge and streams (FR-S3, FR-S4)' })
  async getPublicProfile(@Param('id') id: string) {
    return this.streamersService.getPublicProfile(id);
  }

  @Post(':id/follow')
  @ApiOperation({ summary: 'Follow a verified streamer (FR-N1)' })
  async follow(@CurrentUser('id') followerId: string, @Param('id') streamerProfileId: string) {
    return this.streamersService.follow(followerId, streamerProfileId);
  }

  @Delete(':id/follow')
  @ApiOperation({ summary: 'Unfollow a streamer (FR-N1)' })
  async unfollow(@CurrentUser('id') followerId: string, @Param('id') streamerProfileId: string) {
    return this.streamersService.unfollow(followerId, streamerProfileId);
  }
}
