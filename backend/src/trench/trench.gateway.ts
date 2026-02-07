import { Logger, OnModuleInit } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';

import {
  AgentThinkReasonEvent,
  EventBusChannel,
  EventBusService,
} from '../realtime';
import {
  AgentThinkReasonEventDto,
  createWsMessage,
  LeaderboardUpdateEventDto,
  PriceUpdateEventDto,
  SubscribeTrenchDto,
  SubscribeUserDto,
  TransactionEventDto,
  TrenchUpdateEventDto,
  WsErrorEventDto,
  WsEventType,
} from './dto/ws-events.dto';

/**
 * Trench WebSocket Gateway
 *
 * 提供实时数据推送功能：
 * - trenchUpdate: Trench 状态更新（充值、提现等导致状态变化）
 * - priceUpdate: 价格更新（买入/卖出交易）
 * - transaction: 新交易通知
 * - leaderboardUpdate: 排行榜更新
 *
 * 客户端连接后，可以订阅特定 trench 的房间：
 * - subscribeTrench: 订阅 trench
 * - unsubscribeTrench: 取消订阅 trench
 */
@WebSocketGateway({
  namespace: '/trench',
  cors: {
    origin: '*', // 生产环境应配置具体域名
    credentials: true,
  },
  transports: ['websocket', 'polling'],
})
export class TrenchGateway
  implements
    OnGatewayInit,
    OnGatewayConnection,
    OnGatewayDisconnect,
    OnModuleInit
{
  private readonly logger = new Logger(TrenchGateway.name);

  @WebSocketServer()
  server: Server;

  constructor(private readonly eventBus: EventBusService) {}

  /**
   * 模块初始化时订阅 EventBus 事件
   */
  async onModuleInit() {
    // 订阅 Trench 更新事件
    await this.eventBus.subscribe(
      EventBusChannel.TRENCH_UPDATE,
      (payload: {
        trenchId: number;
        data: TrenchUpdateEventDto;
        broadcast?: boolean;
      }) => {
        if (payload.broadcast) {
          // 新 Trench 创建时广播给所有客户端
          this.broadcastTrenchUpdate(payload.data);
        } else {
          // 普通更新发送到特定房间
          this.emitTrenchUpdate(payload.trenchId, payload.data);
        }
      },
    );

    // 订阅价格更新事件
    await this.eventBus.subscribe(
      EventBusChannel.PRICE_UPDATE,
      (payload: { trenchId: number; data: PriceUpdateEventDto }) => {
        this.emitPriceUpdate(payload.trenchId, payload.data);
      },
    );

    // 订阅交易事件
    await this.eventBus.subscribe(
      EventBusChannel.TRANSACTION,
      (payload: { trenchId: number; data: TransactionEventDto }) => {
        this.emitTransaction(payload.trenchId, payload.data);
      },
    );

    // 订阅排行榜更新事件
    await this.eventBus.subscribe(
      EventBusChannel.LEADERBOARD_UPDATE,
      (payload: { trenchId: number; data: LeaderboardUpdateEventDto }) => {
        this.emitLeaderboardUpdate(payload.trenchId, payload.data);
      },
    );

    // 订阅 Agent 思考过程事件（thinking / decision）
    await this.eventBus.subscribe(
      EventBusChannel.AGENT_THINK_REASON,
      (payload: AgentThinkReasonEvent) => {
        this.emitAgentThinkReason(payload.turnkeyAddress, payload);
      },
    );

    this.logger.log('TrenchGateway subscribed to EventBus channels');
  }

  /**
   * Gateway 初始化
   */
  afterInit(server: Server) {
    this.logger.log('Trench WebSocket Gateway initialized');
  }

  /**
   * 客户端连接
   */
  handleConnection(client: Socket) {
    this.logger.log(`Client connected: ${client.id}`);
  }

  /**
   * 客户端断开连接
   */
  handleDisconnect(client: Socket) {
    this.logger.log(`Client disconnected: ${client.id}`);
  }

  /**
   * 订阅 Trench
   * 客户端发送: { trenchId: number }
   */
  @SubscribeMessage(WsEventType.SUBSCRIBE_TRENCH)
  handleSubscribeTrench(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: SubscribeTrenchDto,
  ) {
    const { trenchId } = data;

    if (!trenchId || typeof trenchId !== 'number') {
      const errorMessage = createWsMessage<WsErrorEventDto>(WsEventType.ERROR, {
        code: 'INVALID_TRENCH_ID',
        message: 'trenchId must be a number',
      });
      client.emit(WsEventType.ERROR, errorMessage);
      return;
    }

    const roomName = this.getTrenchRoom(trenchId);
    client.join(roomName);
    this.logger.log(`Client ${client.id} subscribed to trench ${trenchId}`);

    return { success: true, trenchId, room: roomName };
  }

  /**
   * 取消订阅 Trench
   */
  @SubscribeMessage(WsEventType.UNSUBSCRIBE_TRENCH)
  handleUnsubscribeTrench(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: SubscribeTrenchDto,
  ) {
    const { trenchId } = data;

    if (!trenchId || typeof trenchId !== 'number') {
      return { success: false, error: 'Invalid trenchId' };
    }

    const roomName = this.getTrenchRoom(trenchId);
    client.leave(roomName);
    this.logger.log(`Client ${client.id} unsubscribed from trench ${trenchId}`);

    return { success: true, trenchId };
  }

  /**
   * 订阅用户房间
   * 用于接收该用户 Agent 的思考事件
   * 客户端发送: { turnkeyAddress: string }
   */
  @SubscribeMessage(WsEventType.SUBSCRIBE_USER)
  handleSubscribeUser(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: SubscribeUserDto,
  ) {
    const { turnkeyAddress } = data;

    if (!turnkeyAddress || typeof turnkeyAddress !== 'string') {
      const errorMessage = createWsMessage<WsErrorEventDto>(WsEventType.ERROR, {
        code: 'INVALID_TURNKEY_ADDRESS',
        message: 'turnkeyAddress must be a string',
      });
      client.emit(WsEventType.ERROR, errorMessage);
      return;
    }

    const roomName = this.getUserRoom(turnkeyAddress);
    client.join(roomName);
    this.logger.log(
      `Client ${client.id} subscribed to user room ${turnkeyAddress.slice(0, 8)}...`,
    );

    return { success: true, turnkeyAddress, room: roomName };
  }

  /**
   * 取消订阅用户房间
   */
  @SubscribeMessage(WsEventType.UNSUBSCRIBE_USER)
  handleUnsubscribeUser(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: SubscribeUserDto,
  ) {
    const { turnkeyAddress } = data;

    if (!turnkeyAddress || typeof turnkeyAddress !== 'string') {
      return { success: false, error: 'Invalid turnkeyAddress' };
    }

    const roomName = this.getUserRoom(turnkeyAddress);
    client.leave(roomName);
    this.logger.log(
      `Client ${client.id} unsubscribed from user room ${turnkeyAddress.slice(0, 8)}...`,
    );

    return { success: true, turnkeyAddress };
  }

  // ============== 推送方法 (供其他服务调用) ==============

  /**
   * 广播 Trench 更新给所有客户端 (新 Trench 创建时使用)
   */
  async broadcastTrenchUpdate(data: TrenchUpdateEventDto) {
    const message = createWsMessage(WsEventType.TRENCH_UPDATE, data);
    this.server.emit(WsEventType.TRENCH_UPDATE, message);
    const totalClients = await this.getTotalConnections();
    this.logger.log(
      `[Emit] trenchUpdate (broadcast) to ${totalClients} clients trenchId=${data.trenchId} isNew=${data.isNew} status=${data.status}`,
    );
  }

  /**
   * 推送 Trench 状态更新到特定房间
   */
  emitTrenchUpdate(trenchId: number, data: TrenchUpdateEventDto) {
    const roomName = this.getTrenchRoom(trenchId);
    const roomSize = this.getRoomSize(trenchId);
    const message = createWsMessage(WsEventType.TRENCH_UPDATE, data);
    this.server.to(roomName).emit(WsEventType.TRENCH_UPDATE, message);
    this.logger.log(
      `[Emit] trenchUpdate room=${roomName} clients=${roomSize} data=${JSON.stringify(data)}`,
    );
  }

  /**
   * 推送价格更新
   */
  emitPriceUpdate(trenchId: number, data: PriceUpdateEventDto) {
    const roomName = this.getTrenchRoom(trenchId);
    const roomSize = this.getRoomSize(trenchId);
    const message = createWsMessage(WsEventType.PRICE_UPDATE, data);
    this.server.to(roomName).emit(WsEventType.PRICE_UPDATE, message);
    this.logger.log(
      `[Emit] priceUpdate room=${roomName} clients=${roomSize} priceUsdc=${data.priceUsdc}`,
    );
  }

  /**
   * 推送新交易
   */
  emitTransaction(trenchId: number, data: TransactionEventDto) {
    const roomName = this.getTrenchRoom(trenchId);
    const roomSize = this.getRoomSize(trenchId);
    const message = createWsMessage(WsEventType.TRANSACTION, data);
    this.server.to(roomName).emit(WsEventType.TRANSACTION, message);
    this.logger.log(
      `[Emit] transaction room=${roomName} clients=${roomSize} txType=${data.txType} user=${data.userAddress.slice(0, 8)}...`,
    );
  }

  /**
   * 推送排行榜更新
   */
  emitLeaderboardUpdate(trenchId: number, data: LeaderboardUpdateEventDto) {
    const roomName = this.getTrenchRoom(trenchId);
    const roomSize = this.getRoomSize(trenchId);
    const message = createWsMessage(WsEventType.LEADERBOARD_UPDATE, data);
    this.server.to(roomName).emit(WsEventType.LEADERBOARD_UPDATE, message);
    this.logger.log(
      `[Emit] leaderboardUpdate room=${roomName} clients=${roomSize} participants=${data.totalParticipants}`,
    );
  }

  /**
   * 推送 Agent 思考过程事件到用户房间
   */
  emitAgentThinkReason(turnkeyAddress: string, data: AgentThinkReasonEventDto) {
    const roomName = this.getUserRoom(turnkeyAddress);
    const roomSize = this.getUserRoomSize(turnkeyAddress);
    const message = createWsMessage(WsEventType.AGENT_THINK_REASON, data);
    this.server.to(roomName).emit(WsEventType.AGENT_THINK_REASON, message);
    this.logger.log(
      `[Emit] agentThinkReason room=${roomName} clients=${roomSize} status=${data.status} phase=${data.phase}`,
    );
  }

  /**
   * 广播到所有连接（用于全局公告等）
   */
  broadcastAll(event: WsEventType, data: any) {
    const message = createWsMessage(event, data);
    this.server.emit(event, message);
    this.logger.debug(`Broadcasted ${event} to all clients`);
  }

  /**
   * 获取房间在线人数
   */
  getRoomSize(trenchId: number): number {
    const roomName = this.getTrenchRoom(trenchId);
    const room = this.server.sockets?.adapter?.rooms?.get(roomName);
    return room ? room.size : 0;
  }

  /**
   * 获取总连接数
   */
  async getTotalConnections(): Promise<number> {
    const sockets = await this.server.fetchSockets();
    return sockets.length;
  }

  // ============== 私有方法 ==============

  /**
   * 生成 trench 房间名
   */
  private getTrenchRoom(trenchId: number): string {
    return `trench:${trenchId}`;
  }

  /**
   * 生成用户房间名
   */
  private getUserRoom(turnkeyAddress: string): string {
    return `user:${turnkeyAddress}`;
  }

  /**
   * 获取用户房间在线人数
   */
  getUserRoomSize(turnkeyAddress: string): number {
    const roomName = this.getUserRoom(turnkeyAddress);
    const room = this.server.sockets?.adapter?.rooms?.get(roomName);
    return room ? room.size : 0;
  }
}
