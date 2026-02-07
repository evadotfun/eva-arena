import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PinataSDK } from 'pinata';

import { ErrorCode } from '../common/constants/error-code.constant';
import { BusinessException } from '../common/exceptions';

@Injectable()
export class IpfsService {
  private readonly logger = new Logger(IpfsService.name);
  private pinata: PinataSDK;
  private gateway: string;

  constructor(private readonly configService: ConfigService) {
    const pinataJwt = this.configService.get<string>('pinata.jwt');
    this.gateway = this.configService.get<string>('pinata.gateway');

    if (!pinataJwt) {
      throw new Error('PINATA_JWT is not configured');
    }

    if (!this.gateway) {
      throw new Error('PINATA_GATEWAY is not configured');
    }

    this.pinata = new PinataSDK({
      pinataJwt,
      pinataGateway: this.gateway,
    });

    this.logger.log('Pinata SDK initialized successfully');
  }

  /**
   * Upload a file to IPFS via Pinata
   * @param file Express Multer File
   * @returns Object with CID and Gateway URL
   */
  async uploadFile(file: Express.Multer.File): Promise<{
    cid: string;
    url: string;
    name: string;
    size: number;
    mimeType: string;
  }> {
    try {
      this.logger.log(
        `Uploading file: ${file.originalname} (${file.mimetype}, ${file.size} bytes)`,
      );

      // Create a File object from the buffer
      // Convert Buffer to Uint8Array for proper BlobPart compatibility
      const fileToUpload = new File(
        [new Uint8Array(file.buffer)],
        file.originalname,
        {
          type: file.mimetype,
        },
      );

      // Upload to Pinata using v2 SDK API
      // Use .public for public files, or .private for private files
      const upload = await this.pinata.upload.public
        .file(fileToUpload)
        .name(file.originalname);

      this.logger.log(`File uploaded successfully. CID: ${upload.cid}`);

      return {
        cid: upload.cid,
        url: `https://${this.gateway}/ipfs/${upload.cid}`,
        name: upload.name,
        size: upload.size,
        mimeType: file.mimetype,
      };
    } catch (error) {
      this.logger.error(`Failed to upload file: ${error.message}`);
      throw new BusinessException(
        ErrorCode.FILE_UPLOAD_FAILED,
        `Failed to upload file to IPFS: ${error.message}`,
      );
    }
  }

  /**
   * Upload metadata with image to IPFS
   * Step 1: Upload the image file to IPFS and get the URL
   * Step 2: Create metadata JSON with image URL and upload it to IPFS
   * @param file Express Multer File (image)
   * @param metadata Token metadata fields
   * @returns Object with metadata CID/URL and image CID/URL
   */
  async uploadMetadata(
    file: Express.Multer.File,
    metadata: {
      name: string;
      symbol: string;
      description: string;
      twitter?: string;
      telegram?: string;
      website?: string;
    },
  ): Promise<{
    metadataCid: string;
    metadataUrl: string;
    imageCid: string;
    imageUrl: string;
  }> {
    try {
      this.logger.log(
        `Starting metadata upload with image. File: ${file.originalname}`,
      );

      const imageUpload = await this.uploadFile(file);
      this.logger.log(`Image uploaded. CID: ${imageUpload.cid}`);

      const metadataJson = {
        name: metadata.name,
        symbol: metadata.symbol,
        description: metadata.description,
        image: imageUpload.url,
        showName: true,
        ...(metadata.twitter && { twitter: metadata.twitter }),
        ...(metadata.telegram && { telegram: metadata.telegram }),
        ...(metadata.website && { website: metadata.website }),
        createOn: 'https://eva.fun',
      };

      this.logger.log(`Metadata JSON created: ${JSON.stringify(metadataJson)}`);

      const metadataString = JSON.stringify(metadataJson, null, 2);
      const metadataBlob = new Blob([metadataString], {
        type: 'application/json',
      });
      const metadataFile = new File([metadataBlob], 'metadata.json', {
        type: 'application/json',
      });

      const metadataUpload = await this.pinata.upload.public
        .file(metadataFile)
        .name(`${metadata.symbol}-metadata.json`);

      this.logger.log(
        `Metadata uploaded successfully. CID: ${metadataUpload.cid}`,
      );

      return {
        metadataCid: metadataUpload.cid,
        metadataUrl: `https://${this.gateway}/ipfs/${metadataUpload.cid}`,
        imageCid: imageUpload.cid,
        imageUrl: imageUpload.url,
      };
    } catch (error) {
      this.logger.error(
        `Failed to upload metadata with image: ${error.message}`,
      );
      throw new BusinessException(
        ErrorCode.FILE_UPLOAD_FAILED,
        `Failed to upload metadata with image to IPFS: ${error.message}`,
      );
    }
  }

  /**
   * Upload an avatar image to IPFS
   * @param file Express Multer File (image)
   * @returns Object with avatar URL
   */
  async uploadAvatar(file: Express.Multer.File): Promise<{ url: string }> {
    try {
      this.logger.log(
        `Uploading avatar: ${file.originalname} (${file.mimetype}, ${file.size} bytes)`,
      );

      const fileToUpload = new File(
        [new Uint8Array(file.buffer)],
        file.originalname,
        {
          type: file.mimetype,
        },
      );

      const upload = await this.pinata.upload.public
        .file(fileToUpload)
        .name(`avatar-${Date.now()}-${file.originalname}`);

      this.logger.log(`Avatar uploaded successfully. CID: ${upload.cid}`);

      return {
        url: `https://${this.gateway}/ipfs/${upload.cid}`,
      };
    } catch (error) {
      this.logger.error(`Failed to upload avatar: ${error.message}`);
      throw new BusinessException(
        ErrorCode.FILE_UPLOAD_FAILED,
        `Failed to upload avatar to IPFS: ${error.message}`,
      );
    }
  }
}
