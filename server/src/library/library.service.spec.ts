import { ForbiddenException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { Model } from 'mongoose';
import type { RedisService } from '../redis/redis.service';
import type { PipelineOrchestrator } from '../pipeline/pipeline.orchestrator';
import type { AuthUser } from '../auth/auth-user.interface';
import { RoleCode } from '../common/constants/roles';
import { LibraryService } from './library.service';

function user(patch: Partial<AuthUser> = {}): AuthUser {
  return {
    userId: 'u1',
    username: 'alice',
    roles: [RoleCode.USER],
    permissions: [],
    teamIds: [],
    ...patch,
  };
}

function createService() {
  const em = {
    findOne: jest.fn(),
    create: jest.fn((_entity, data) => data),
    save: jest.fn(async (data) => data),
    query: jest.fn().mockResolvedValue([]),
  };
  const redis = {
    get: jest.fn().mockResolvedValue(null),
    set: jest.fn().mockResolvedValue("OK"),
    incr: jest.fn().mockResolvedValue(1),
  };
  const service = new LibraryService(
    em as unknown as EntityManager,
    {} as Model<never>,
    redis as unknown as RedisService,
    {} as PipelineOrchestrator,
  );
  return { service, em, redis };
}

describe('LibraryService 库级可见性', () => {
  it('readableScope：管理员不受限，不查库', async () => {
    const { service, em } = createService();

    await expect(
      service.readableScope(user({ roles: [RoleCode.ADMIN] })),
    ).resolves.toEqual({
      unrestricted: true,
      ids: [],
      userId: 'u1',
    });
    expect(em.query).not.toHaveBeenCalled();
  });

  it('readableScope：普通用户按多团队关联表查可读库', async () => {
    const { service, em, redis } = createService();
    em.query.mockResolvedValue([{ id: 'l1' }, { id: 'l2' }]);

    const scope = await service.readableScope(user({ teamIds: ['t1', 't2'] }));

    expect(scope).toEqual({
      unrestricted: false,
      ids: ['l1', 'l2'],
      userId: 'u1',
    });
    expect(em.query).toHaveBeenCalledWith(
      expect.stringContaining('kh_library_team'),
      ['u1', ['t1', 't2']],
    );
    expect(redis.set).toHaveBeenCalled();
  });

  it('readableScope：命中缓存时不再查库', async () => {
    const { service, em, redis } = createService();
    const cached = { unrestricted: false, ids: ['l9'], userId: 'u1' };
    redis.get.mockImplementation(async (key: string) =>
      key === 'kh:library:scope:version' ? '3' : JSON.stringify(cached),
    );

    await expect(service.readableScope(user())).resolves.toEqual(cached);
    expect(em.query).not.toHaveBeenCalled();
  });

  it('assertReadableLibrary：多团队命中可读', async () => {
    const { service, em } = createService();
    em.findOne.mockResolvedValue({
      id: 'l1',
      isPublic: false,
      ownerId: 'u2',
      deleted: false,
    });
    em.query.mockResolvedValue([{ team_id: 't2' }]);

    await expect(
      service.assertReadableLibrary('l1', user({ teamIds: ['t2'] })),
    ).resolves.toEqual(expect.objectContaining({ id: 'l1' }));
  });

  it('assertReadableLibrary：不在关联团队时 403', async () => {
    const { service, em } = createService();
    em.findOne.mockResolvedValue({
      id: 'l1',
      isPublic: false,
      ownerId: 'u2',
      deleted: false,
    });
    em.query.mockResolvedValue([]);

    await expect(
      service.assertReadableLibrary('l1', user({ teamIds: ['t9'] })),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('create：teamIds 写入关联表', async () => {
    const { service, em, redis } = createService();

    await service.create(
      { name: '研发规范', teamIds: ['t1', 't2'] },
      user(),
    );

    expect(em.query).toHaveBeenCalledWith(
      expect.stringContaining('DELETE FROM kh_library_team'),
      [expect.any(String)],
    );
    expect(em.query).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO kh_library_team'),
      [expect.any(String), 't1', 't2'],
    );
    expect(redis.incr).toHaveBeenCalled();
  });
});
