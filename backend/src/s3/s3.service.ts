import { randomUUID } from 'crypto';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { ErrorCode } from '../common/constants/error-code.constant';
import { BusinessException } from '../common/exceptions';

@Injectable()
export class S3Service {
  private readonly logger = new Logger(S3Service.name);
  private readonly s3Client: S3Client;
  private readonly bucket: string;
  private readonly region: string;
  private readonly baseUrl: string;

  constructor(private readonly configService: ConfigService) {
    const accessKeyId = this.configService.get<string>('s3.accessKeyId');
    const secretAccessKey =
      this.configService.get<string>('s3.secretAccessKey');
    this.bucket = this.configService.get<string>('s3.bucket');
    this.region = this.configService.get<string>('s3.region');
    this.baseUrl = this.configService.get<string>('s3.baseUrl');

    if (!accessKeyId || !secretAccessKey) {
      this.logger.warn('AWS S3 credentials not configured');
    }

    this.s3Client = new S3Client({
      region: this.region,
      credentials: {
        accessKeyId: accessKeyId || '',
        secretAccessKey: secretAccessKey || '',
      },
    });

    this.logger.log(`S3 Service initialized with bucket: ${this.bucket}`);
  }

  /**
   * Upload a file to S3
   * @param file Express Multer File
   * @param folder Optional folder path in S3
   * @returns Object with the file URL
   */
  async uploadFile(
    file: Express.Multer.File,
    folder: string = 'avatars',
  ): Promise<{
    url: string;
    key: string;
    size: number;
    mimeType: string;
  }> {
    try {
      // Generate unique filename
      const fileExtension = file.originalname.split('.').pop() || 'png';
      const uniqueFileName = `${randomUUID()}.${fileExtension}`;
      const key = `${folder}/${uniqueFileName}`;

      this.logger.log(
        `Uploading file to S3: ${file.originalname} -> ${key} (${file.mimetype}, ${file.size} bytes)`,
      );

      const command = new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: file.buffer,
        ContentType: file.mimetype,
        ACL: 'public-read', // 设置公开读取权限
      });

      await this.s3Client.send(command);

      const url = `${this.baseUrl}${key}`;

      this.logger.log(`File uploaded successfully to S3: ${url}`);

      return {
        url,
        key,
        size: file.size,
        mimeType: file.mimetype,
      };
    } catch (error) {
      this.logger.error(`Failed to upload file to S3: ${error.message}`);
      throw new BusinessException(
        ErrorCode.FILE_UPLOAD_FAILED,
        `Failed to upload file to S3: ${error.message}`,
      );
    }
  }

  /**
   * Upload an avatar image to S3
   * @param file Express Multer File (image)
   * @returns Object with avatar URL
   */
  async uploadAvatar(file: Express.Multer.File): Promise<{ url: string }> {
    const result = await this.uploadFile(file, 'avatars');
    return { url: result.url };
  }
}
