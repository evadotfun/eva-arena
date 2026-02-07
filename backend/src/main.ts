import * as fs from 'fs';
import {
  BadRequestException,
  Logger,
  ValidationError,
  ValidationPipe,
} from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

import { AppModule } from './app.module';
import { NotFoundExceptionFilter } from './common/filters/not-found.filter';
import { CustomExceptionFilter } from './custom-exception/custom-exception.filter';

async function bootstrap() {
  const logger = new Logger('Bootstrap');

  const app = await NestFactory.create(AppModule);

  app.setGlobalPrefix('api');

  app.useGlobalFilters(
    new CustomExceptionFilter(),
    new NotFoundExceptionFilter(),
  );
  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      transformOptions: { enableImplicitConversion: true },
      exceptionFactory: (errors: ValidationError[]) => {
        const errorMessages: string[] = [];
        errors.forEach((error) =>
          Object.entries(error.constraints!).forEach((elt) =>
            errorMessages.push(elt[1]),
          ),
        );
        throw new BadRequestException(errorMessages.join(', '));
      },
    }),
  );

  app.enableCors({
    origin: true,
    credentials: true,
    methods: 'GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS',
  });

  const config = new DocumentBuilder()
    .setTitle('Eva api server')
    .setDescription('The Eva API description')
    .addServer('http://localhost:8080', 'Local server (IPv4)')
    .addServer('http://[::1]:8080', 'Local server (IPv6)')
    .setVersion('1.0')
    .addBearerAuth()
    .build();

  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('api/swagger', app, document);

  logger.log(`Environment: ${process.env.NODE_ENV}`);
  if (process.env.NODE_ENV === 'development') {
    fs.writeFileSync('./swagger/swagger.json', JSON.stringify(document));
  }
  const port = process.env.PORT ?? 8080;
  await app.listen(port);

  const appUrl = await app.getUrl();
  logger.log(`🚀 Application is running on: ${appUrl}`);
  logger.log(`📝 Swagger documentation: ${appUrl}/api/swagger`);
}

bootstrap();
