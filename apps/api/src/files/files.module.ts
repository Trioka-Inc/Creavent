import { Global, Module } from '@nestjs/common';
import { FilesController, PublicFilesController } from './files.controller.js';
import { FilesService } from './files.service.js';
import { createStorage, STORAGE } from './storage.js';

@Global()
@Module({
  controllers: [FilesController, PublicFilesController],
  providers: [FilesService, { provide: STORAGE, useFactory: createStorage }],
  exports: [FilesService, STORAGE],
})
export class FilesModule {}
