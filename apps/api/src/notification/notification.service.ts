import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectEntityManager } from '@nestjs/typeorm';
import { EntityManager } from 'typeorm';
import { nextSnowflakeId } from '../common/snowflake-id';
import { UserEntity } from '../user/entities/user.entity';
import { AuthUser } from '../auth/auth-user.interface';
import { NotificationEntity } from './entities/notification.entity';

/** 站内通知服务：列表 / 未读数 / 已读 / 管理员广播 */
@Injectable()
export class NotificationService {
  constructor(
    @InjectEntityManager()
    private readonly em: EntityManager,
  ) {}

  async list(user: AuthUser, page = 1, pageSize = 20) {
    const [items, total] = await this.em.findAndCount(NotificationEntity, {
      where: { userId: user.userId },
      order: { createdAt: 'DESC' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
    return { items, total, page, pageSize };
  }

  async unreadCount(user: AuthUser) {
    const count = await this.em.count(NotificationEntity, {
      where: { userId: user.userId, isRead: false },
    });
    return { count };
  }

  async markRead(id: string, user: AuthUser) {
    const item = await this.em.findOne(NotificationEntity, {
      where: { id, userId: user.userId },
    });
    if (!item) throw new NotFoundException('通知不存在');
    if (!item.isRead) {
      item.isRead = true;
      await this.em.save(item);
    }
    return item;
  }

  async markAllRead(user: AuthUser) {
    await this.em.update(
      NotificationEntity,
      { userId: user.userId, isRead: false },
      { isRead: true },
    );
    return { ok: true };
  }

  /** 管理员广播：userIds 为空表示全体启用用户 */
  async broadcast(
    dto: { title: string; content: string; userIds?: string[] },
    sender: AuthUser,
  ) {
    let userIds = dto.userIds?.filter(Boolean) ?? [];
    if (!userIds.length) {
      const users = await this.em.find(UserEntity, {
        where: { status: 1, deleted: false },
      });
      userIds = users.map((u) => u.id);
    }

    const rows = userIds.map((userId) =>
      this.em.create(NotificationEntity, {
        id: nextSnowflakeId(),
        userId,
        type: 'system',
        title: dto.title,
        content: dto.content,
        documentId: null,
        senderId: sender.userId,
        senderName: sender.realName ?? sender.username,
        isRead: false,
      }),
    );
    await this.em.save(rows);
    return { count: rows.length };
  }
}
