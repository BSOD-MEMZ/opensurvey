import { Test, TestingModule } from '@nestjs/testing';
import { ResponseSchemaService } from '../services/responseScheme.service';
import { MongoRepository } from 'typeorm';
import { ResponseSchema } from 'src/models/responseSchema.entity';
import { mockResponseSchema } from './mockResponseSchema';
import { getRepositoryToken } from '@nestjs/typeorm';
import { cloneDeep } from 'lodash';

describe('ResponseSchemaService', () => {
  let service: ResponseSchemaService;
  let responseSchemaRepository: MongoRepository<ResponseSchema>;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ResponseSchemaService,
        {
          provide: getRepositoryToken(ResponseSchema),
          useValue: {
            findOne: jest.fn().mockResolvedValue(mockResponseSchema),
            create: jest.fn(),
            save: jest.fn(),
            updateOne: jest.fn(),
          },
        },
      ],
    }).compile();

    service = module.get<ResponseSchemaService>(ResponseSchemaService);
    responseSchemaRepository = module.get<MongoRepository<ResponseSchema>>(
      getRepositoryToken(ResponseSchema),
    );
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('publishResponseSchema', () => {
    it('should update existing response schema', async () => {
      jest
        .spyOn(responseSchemaRepository, 'save')
        .mockResolvedValueOnce(undefined);

      const params = {
        title: 'testTitle',
        surveyPath: mockResponseSchema.surveyPath,
        code: {},
        pageId: mockResponseSchema.pageId,
      };

      await service.publishResponseSchema(params);

      expect(responseSchemaRepository.findOne).toHaveBeenCalledWith({
        where: {
          surveyPath: params.surveyPath,
        },
      });
      expect(responseSchemaRepository.create).toHaveBeenCalledTimes(0);
      expect(responseSchemaRepository.save).toHaveBeenCalledTimes(1);
    });

    it('should create new response schema if not exists', async () => {
      jest
        .spyOn(responseSchemaRepository, 'findOne')
        .mockResolvedValueOnce(null);
      const params = {
        title: 'testTitle',
        surveyPath: mockResponseSchema.surveyPath,
        code: {},
        pageId: mockResponseSchema.pageId,
      };
      await service.publishResponseSchema(params);

      expect(responseSchemaRepository.findOne).toHaveBeenCalledWith({
        where: {
          surveyPath: params.surveyPath,
        },
      });
      expect(responseSchemaRepository.create).toHaveBeenCalledTimes(1);
      expect(responseSchemaRepository.save).toHaveBeenCalledTimes(1);
    });
  });

  describe('syncPublishedSkin', () => {
    it('only updates presentation fields, keeping published content', async () => {
      const published = cloneDeep(mockResponseSchema);
      published.code = {
        bannerConf: {
          titleConfig: { mainTitle: 'published title', subTitle: 'sub' },
          bannerConfig: { bgImage: '/old.webp', videoLink: '', postImg: '' },
        },
        skinConf: {
          backgroundConf: { color: '#fff', type: 'color', image: '' },
          themeConf: { color: '#77eedd' },
          contentConf: { opacity: 100 },
          skinColor: '#444466',
          inputBgColor: '#ffffff',
        },
        bottomConf: { logoImage: '/old-logo.webp', logoImageWidth: '60%' },
        dataConf: { dataList: [{ field: 'q1', title: 'published question' }] },
      } as any;
      jest
        .spyOn(responseSchemaRepository, 'findOne')
        .mockResolvedValueOnce(published);
      const saveSpy = jest
        .spyOn(responseSchemaRepository, 'save')
        .mockResolvedValueOnce(undefined);

      await service.syncPublishedSkin({
        pageId: published.pageId,
        bannerConfig: { bgImage: '/new.webp', videoLink: '', postImg: '' },
        skinConf: {
          backgroundConf: { color: '#000', type: 'color', image: '' },
          themeConf: { color: '#00ff00' },
          contentConf: { opacity: 50 },
          skinColor: '#444466',
          inputBgColor: '#ffffff',
        },
        bottomConf: { logoImage: '/new-logo.webp', logoImageWidth: '80%' },
      });

      expect(responseSchemaRepository.findOne).toHaveBeenCalledWith({
        where: { pageId: published.pageId },
      });
      const saved = saveSpy.mock.calls[0][0];
      expect(saved.code.bannerConf.titleConfig.mainTitle).toBe(
        'published title',
      );
      expect(saved.code.bannerConf.bannerConfig.bgImage).toBe('/new.webp');
      expect(saved.code.skinConf.themeConf.color).toBe('#00ff00');
      expect(saved.code.bottomConf.logoImage).toBe('/new-logo.webp');
      expect(saved.code.dataConf.dataList[0].title).toBe(
        'published question',
      );
    });
  });

  describe('getResponseSchemaByPath', () => {
    it('should return response schema by survey path', async () => {
      jest
        .spyOn(responseSchemaRepository, 'findOne')
        .mockResolvedValueOnce(mockResponseSchema);

      const result = await service.getResponseSchemaByPath(
        mockResponseSchema.surveyPath,
      );

      expect(result).toEqual(mockResponseSchema);
      expect(responseSchemaRepository.findOne).toHaveBeenCalledWith({
        where: {
          surveyPath: mockResponseSchema.surveyPath,
        },
      });
    });
  });

  describe('getResponseSchemaByPageId', () => {
    it('should return response schema by page ID', async () => {
      jest
        .spyOn(responseSchemaRepository, 'findOne')
        .mockResolvedValueOnce(mockResponseSchema);

      const result = await service.getResponseSchemaByPageId(
        mockResponseSchema.pageId,
      );

      expect(result).toEqual(mockResponseSchema);
      expect(responseSchemaRepository.findOne).toHaveBeenCalledWith({
        where: { pageId: mockResponseSchema.pageId },
      });
    });
  });

  describe('deleteResponseSchema', () => {
    it('should delete response schema by survey path', async () => {
      jest
        .spyOn(responseSchemaRepository, 'updateOne')
        .mockResolvedValueOnce(cloneDeep(mockResponseSchema));

      await service.deleteResponseSchema({
        surveyPath: mockResponseSchema.surveyPath,
      });

      expect(responseSchemaRepository.updateOne).toHaveBeenCalledWith(
        {
          surveyPath: mockResponseSchema.surveyPath,
        },
        {
          $set: {
            isDeleted: true,
            updatedAt: expect.any(Date),
          },
        },
      );
    });
  });

  describe('recoverResponseSchema', () => {
    it('should recover response schema by survey path', async () => {
      jest
        .spyOn(responseSchemaRepository, 'updateOne')
        .mockResolvedValueOnce(cloneDeep(mockResponseSchema));

      await service.recoverResponseSchema({
        surveyPath: mockResponseSchema.surveyPath,
      });

      expect(responseSchemaRepository.updateOne).toHaveBeenCalledWith(
        {
          surveyPath: mockResponseSchema.surveyPath,
        },
        {
          $set: {
            isDeleted: null,
            updatedAt: expect.any(Date),
          },
        },
      );
    });
  });

  describe('completeDeleteResponseSchema', () => {
    it('should complete delete response schema by survey path', async () => {
      jest
        .spyOn(responseSchemaRepository, 'updateOne')
        .mockResolvedValueOnce(cloneDeep(mockResponseSchema));

      await service.completeDeleteResponseSchema({
        surveyPath: mockResponseSchema.surveyPath,
      });

      expect(responseSchemaRepository.updateOne).toHaveBeenCalledWith(
        {
          surveyPath: mockResponseSchema.surveyPath,
        },
        {
          $set: {
            isCompleteDeleted: true,
            updatedAt: expect.any(Date),
          },
        },
      );
    });
  });
});
