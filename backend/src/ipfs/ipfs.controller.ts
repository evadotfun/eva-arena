import { ErrorCode } from '@/common/constants/error-code.constant';
import { ApiOkCommonResponse } from '@/common/decorators/common-response.decorator';
import { Public } from '@/common/decorators/public.decorators';
import { BusinessException } from '@/common/exceptions';
import {
  Body,
  Controller,
  HttpCode,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';

import {
  UploadAvatarResultDto,
  UploadMetadataDto,
  UploadMetadataResultDto,
  UploadResultDto,
} from './dto';
import { IpfsService } from './ipfs.service';

@ApiTags('IPFS')
@Controller('ipfs')
export class IpfsController {
  constructor(private readonly ipfsService: IpfsService) {}
  private readonly MAX_FILE_SIZE = 10 * 1024 * 1024;

  @Post('upload')
  @HttpCode(200)
  @Public()
  @UseInterceptors(FileInterceptor('file'))
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    description:
      'File to upload to IPFS (supports images, JSON, text files, etc.)',
    type: 'multipart/form-data',
    schema: {
      type: 'object',
      properties: {
        file: {
          type: 'string',
          format: 'binary',
          description: 'The file to be uploaded',
        },
      },
    },
  })
  @ApiOperation({
    summary: 'Upload a file to IPFS via Pinata',
    description:
      'Upload any file to IPFS. Supports images, JSON, text files, etc. Returns the IPFS CID and Gateway URL.',
  })
  @ApiOkCommonResponse(UploadResultDto, 'File uploaded successfully')
  @ApiResponse({ status: 400, description: 'Bad Request' })
  @ApiResponse({ status: 500, description: 'Internal Server Error' })
  async uploadFile(
    @UploadedFile() file: Express.Multer.File,
  ): Promise<UploadResultDto> {
    if (!file) {
      throw new BusinessException(ErrorCode.FILE_NOT_PROVIDED);
    }

    if (file.size > this.MAX_FILE_SIZE) {
      throw new BusinessException(ErrorCode.FILE_SIZE_EXCEEDED);
    }

    const data = await this.ipfsService.uploadFile(file);
    return data;
  }

  @Post('upload-metadata')
  @HttpCode(200)
  @Public()
  @UseInterceptors(FileInterceptor('file'))
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    description:
      'Upload image file with metadata. The image will be uploaded first, then a metadata JSON with the image URL will be uploaded.',
    type: 'multipart/form-data',
    schema: {
      type: 'object',
      properties: {
        file: {
          type: 'string',
          format: 'binary',
          description: 'The image file to be uploaded',
        },
        name: {
          type: 'string',
          description: 'Token name',
          example: 'My Token',
        },
        symbol: {
          type: 'string',
          description: 'Token symbol',
          example: 'MTK',
        },
        description: {
          type: 'string',
          description: 'Token description',
          example: 'This is my awesome token',
        },
        twitter: {
          type: 'string',
          description: 'Twitter URL (optional)',
          example: 'https://twitter.com/mytoken',
        },
        telegram: {
          type: 'string',
          description: 'Telegram URL (optional)',
          example: 'https://t.me/mytoken',
        },
        website: {
          type: 'string',
          description: 'Website URL (optional)',
          example: 'https://mytoken.com',
        },
      },
      required: ['file', 'name', 'symbol', 'description'],
    },
  })
  @ApiOperation({
    summary: 'Upload metadata with image to IPFS',
    description:
      'Upload an image file along with token metadata. First, the image is uploaded to IPFS. Then, a metadata JSON file containing the image URL and other metadata is created and uploaded to IPFS. Returns both the metadata and image IPFS URLs.',
  })
  @ApiOkCommonResponse(
    UploadMetadataResultDto,
    'Metadata and image uploaded successfully',
  )
  @ApiResponse({ status: 400, description: 'Bad Request' })
  @ApiResponse({ status: 500, description: 'Internal Server Error' })
  async uploadMetadata(
    @UploadedFile() file: Express.Multer.File,
    @Body() fields: UploadMetadataDto,
  ): Promise<UploadMetadataResultDto> {
    if (!file) {
      throw new BusinessException(ErrorCode.FILE_NOT_PROVIDED);
    }

    if (file.size > this.MAX_FILE_SIZE) {
      throw new BusinessException(ErrorCode.FILE_SIZE_EXCEEDED);
    }

    if (!file.mimetype.startsWith('image/')) {
      throw new BusinessException(
        ErrorCode.INVALID_FILE_TYPE,
        'Only image files are supported for metadata upload',
      );
    }

    const data = await this.ipfsService.uploadMetadata(file, fields);
    return data;
  }

  @Post('upload-avatar')
  @HttpCode(200)
  @Public()
  @UseInterceptors(FileInterceptor('file'))
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    description: 'Avatar image to upload to IPFS',
    type: 'multipart/form-data',
    schema: {
      type: 'object',
      properties: {
        file: {
          type: 'string',
          format: 'binary',
          description: 'The avatar image file to be uploaded',
        },
      },
      required: ['file'],
    },
  })
  @ApiOperation({
    summary: 'Upload an avatar image to IPFS',
    description:
      'Upload an avatar image to IPFS via Pinata. Returns the IPFS Gateway URL of the uploaded avatar.',
  })
  @ApiOkCommonResponse(UploadAvatarResultDto, 'Avatar uploaded successfully')
  @ApiResponse({ status: 400, description: 'Bad Request' })
  @ApiResponse({ status: 500, description: 'Internal Server Error' })
  async uploadAvatar(
    @UploadedFile() file: Express.Multer.File,
  ): Promise<UploadAvatarResultDto> {
    if (!file) {
      throw new BusinessException(ErrorCode.FILE_NOT_PROVIDED);
    }

    if (file.size > this.MAX_FILE_SIZE) {
      throw new BusinessException(ErrorCode.FILE_SIZE_EXCEEDED);
    }

    if (!file.mimetype.startsWith('image/')) {
      throw new BusinessException(
        ErrorCode.INVALID_FILE_TYPE,
        'Only image files are supported for avatar upload',
      );
    }

    const data = await this.ipfsService.uploadAvatar(file);
    return data;
  }
}
