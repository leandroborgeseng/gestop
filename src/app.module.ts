import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AdminModule } from './admin/admin.module';
import { AuthModule } from './auth/auth.module';
import { MatrizPermissoesGuard } from './auth/matriz/matriz-permissoes.guard';
import { BackupModule } from './backup/backup.module';
import { ChecklistsModule } from './checklists/checklists.module';
import { GlobalHttpExceptionFilter } from './common/http-exception.filter';
import { LimiteAnonimoGuard } from './common/limite-anonimo.guard';
import { opcoesThrottlerPadrao } from './common/throttler-usuario';
import { HealthController, RootController } from './health.controller';
import { IntegracoesModule } from './integracoes/integracoes.module';
import { MobileModule } from './mobile/mobile.module';
import { MonitoramentoModule } from './monitoramento/monitoramento.module';
import { OperacionalModule } from './operacional/operacional.module';
import { AuditModule } from './audit/audit.module';
import { ChamadosModule } from './chamados/chamados.module';
import { RelatoriosModule } from './relatorios/relatorios.module';
import { NotificacoesModule } from './notificacoes/notificacoes.module';
import { CronogramaModule } from './cronograma/cronograma.module';
import { EmailModule } from './email/email.module';
import { DocumentosModule } from './documentos/documentos.module';
import { FiscalizacoesModule } from './fiscalizacoes/fiscalizacoes.module';
import { PrismaModule } from './prisma/prisma.module';
import { StorageModule } from './storage/storage.module';
import { LgpdModule } from './lgpd/lgpd.module';
import { WebmapCamadasModule } from './webmap-camadas/webmap-camadas.module';

/** Teto do ThrottlerGuard por usuário com JWT verificado (ou por IP, nas rotas públicas). */
export const LIMITE_REQUISICOES_POR_MINUTO = 120;

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
    }),
    PrismaModule,
    ThrottlerModule.forRoot([opcoesThrottlerPadrao(LIMITE_REQUISICOES_POR_MINUTO)]),
    EmailModule,
    AuthModule,
    AdminModule,
    BackupModule,
    ChecklistsModule,
    CronogramaModule,
    MobileModule,
    MonitoramentoModule,
    IntegracoesModule,
    OperacionalModule,
    StorageModule,
    LgpdModule,
    AuditModule,
    ChamadosModule,
    FiscalizacoesModule,
    DocumentosModule,
    RelatoriosModule,
    NotificacoesModule,
    WebmapCamadasModule,
  ],
  controllers: [RootController, HealthController],
  providers: [
    // Ordem: JWT barato, sem banco.
    // 1) Anônimo em rota privada → balde de 600/min e, em seguida, 401 (nunca a cota de usuário).
    // 2) JWT verificado → cota por sub (429 se estourou) antes da consulta de sessão.
    // 3) Matriz: sessão e 403. Rotas públicas não entram no balde anônimo.
    { provide: APP_GUARD, useClass: LimiteAnonimoGuard },
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    // 285: guard global único da matriz de permissões (deny-by-default).
    { provide: APP_GUARD, useClass: MatrizPermissoesGuard },
    { provide: APP_FILTER, useClass: GlobalHttpExceptionFilter },
  ],
})
export class AppModule {}
