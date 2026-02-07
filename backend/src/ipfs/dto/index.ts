import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class UploadResultDto {
  @ApiProperty({
    type: 'string',
    description: 'The IPFS CID of the uploaded file',
    example: 'bafkreidvbhs33ighmljlvr7zbv2ywwzcmp5adtf4kqvlly67cy56bdtmve',
    required: true,
  })
  cid: string;

  @ApiProperty({
    type: 'string',
    description: 'The URL to access the file via Pinata Gateway',
    example:
      'https://gateway.pinata.cloud/ipfs/bafkreidvbhs33ighmljlvr7zbv2ywwzcmp5adtf4kqvlly67cy56bdtmve',
    required: true,
  })
  url: string;

  @ApiProperty({
    type: 'string',
    description: 'File name',
    example: 'image.jpg',
    required: true,
  })
  name: string;

  @ApiProperty({
    type: 'number',
    description: 'File size in bytes',
    example: 12345,
    required: true,
  })
  size: number;

  @ApiProperty({
    type: 'string',
    description: 'MIME type of the file',
    example: 'image/jpeg',
    required: true,
  })
  mimeType: string;
}

export class UploadMetadataDto {
  @ApiProperty({
    description: 'Token name',
    example: 'My Token',
    required: true,
  })
  @IsNotEmpty()
  @IsString()
  name: string;

  @ApiProperty({
    description: 'Token symbol',
    example: 'MTK',
    required: true,
  })
  @IsNotEmpty()
  @IsString()
  symbol: string;

  @ApiProperty({
    description: 'Token description',
    example: 'This is my awesome token',
    required: true,
  })
  @IsNotEmpty()
  @IsString()
  description: string;

  @ApiProperty({
    description: 'Twitter URL',
    example: 'https://twitter.com/mytoken',
    required: false,
  })
  @IsOptional()
  @IsString()
  twitter?: string;

  @ApiProperty({
    description: 'Telegram URL',
    example: 'https://t.me/mytoken',
    required: false,
  })
  @IsOptional()
  @IsString()
  telegram?: string;

  @ApiProperty({
    description: 'Website URL',
    example: 'https://mytoken.com',
    required: false,
  })
  @IsOptional()
  @IsString()
  website?: string;
}

export class UploadMetadataResultDto {
  @ApiProperty({
    type: 'string',
    description: 'The IPFS CID of the metadata JSON file',
    example: 'bafkreidvbhs33ighmljlvr7zbv2ywwzcmp5adtf4kqvlly67cy56bdtmve',
    required: true,
  })
  metadataCid: string;

  @ApiProperty({
    type: 'string',
    description: 'The URL to access the metadata via Pinata Gateway',
    example:
      'https://gateway.pinata.cloud/ipfs/bafkreidvbhs33ighmljlvr7zbv2ywwzcmp5adtf4kqvlly67cy56bdtmve',
    required: true,
  })
  metadataUrl: string;

  @ApiProperty({
    type: 'string',
    description: 'The IPFS CID of the uploaded image',
    example: 'bafkreidvbhs33ighmljlvr7zbv2ywwzcmp5adtf4kqvlly67cy56bdtmve',
    required: true,
  })
  imageCid: string;

  @ApiProperty({
    type: 'string',
    description: 'The URL to access the image via Pinata Gateway',
    example:
      'https://gateway.pinata.cloud/ipfs/bafkreidvbhs33ighmljlvr7zbv2ywwzcmp5adtf4kqvlly67cy56bdtmve',
    required: true,
  })
  imageUrl: string;
}

export class UploadAvatarResultDto {
  @ApiProperty({
    type: 'string',
    description: 'The URL to access the avatar via Pinata Gateway',
    example:
      'https://gateway.pinata.cloud/ipfs/bafkreidvbhs33ighmljlvr7zbv2ywwzcmp5adtf4kqvlly67cy56bdtmve',
    required: true,
  })
  url: string;
}
