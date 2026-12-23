import { Injectable, inject } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { type LocalNotificationSchema, LocalNotifications } from '@capacitor/local-notifications';
import { ACTION_TYPE_ID, CHANNEL, type Plan, TIMER_ALERT_ID } from './alerts';
import { toISODate } from './dates';
import { IrrigationEngineService } from './irrigation-engine.service';
import type { AlertExtra } from './runner-protocol';
import { MAX_PARTS, type WateringAlert } from './watering-timer';

/** Permisos de Android para los avisos. `exactAlarms` es null si no se pudo comprobar. */
export interface PermissionStatus {
  notifications: boolean;
  exactAlarms: boolean | null;
}

const ACTION_WATER = 'regar';
const ACTION_DONE = 'ya-regue';
const ACTION_SNOOZE = 'posponer';
const NOTIF_ID_TEST = 1099;

@Injectable({ providedIn: 'root' })
export class NotificationService {
  private engine = inject(IrrigationEngineService);
  private initialised = false;
  /** Qué hacer con «Regar»: empezar el cronómetro. Lo pone quien arranca la app, antes de `init`. */
  onWater: () => Promise<void> = () => Promise.resolve();

  /** Canales de alta prioridad, botones de acción, listeners y permisos. */
  async init(): Promise<void> {
    if (this.initialised || !Capacitor.isNativePlatform()) return;
    this.initialised = true;

    await LocalNotifications.createChannel({
      id: CHANNEL.morning,
      name: 'Evaluación matutina de riego',
      description: 'Alerta diaria matutina con el balance hídrico',
      importance: 5,
      visibility: 1,
      vibration: true,
      lights: true,
    });
    await LocalNotifications.createChannel({
      id: CHANNEL.info,
      name: 'Días sin riego',
      description: 'Aviso de la mañana cuando no hace falta regar (sin sonido)',
      importance: 2,
      visibility: 1,
      vibration: false,
    });
    await LocalNotifications.createChannel({
      id: CHANNEL.overseed,
      name: 'Modo Resiembra',
      description: 'Recordatorio de las 13:00 mientras dure la resiembra',
      importance: 5,
      visibility: 1,
      vibration: true,
    });
    await LocalNotifications.createChannel({
      id: CHANNEL.reminder,
      name: 'Anotar el riego',
      description: 'A tu hora de regar o a las 20:30, si tocaba y no se anotó',
      importance: 3,
      visibility: 1,
      vibration: true,
    });
    await LocalNotifications.createChannel({
      id: CHANNEL.weather,
      name: 'Heladas y calor extremo',
      description: 'Aviso a las 20:00 del día anterior',
      importance: 3,
      visibility: 1,
      vibration: true,
    });
    await LocalNotifications.createChannel({
      id: CHANNEL.timer,
      name: 'Cronómetro de riego',
      description: 'Cuándo cambiar de parte y cuándo cerrar la llave',
      importance: 5,
      visibility: 1,
      vibration: true,
    });

    await LocalNotifications.registerActionTypes({
      types: [
        {
          id: ACTION_TYPE_ID,
          actions: [
            { id: ACTION_WATER, title: '💧 Regar' },
            { id: ACTION_DONE, title: '✅ Ya regué' },
            { id: ACTION_SNOOZE, title: '⏳ Posponer' },
          ],
        },
      ],
    });

    await LocalNotifications.addListener('localNotificationActionPerformed', (event) => {
      void this.onAction(event.actionId, event.notification).catch((e: unknown) =>
        console.error('No se pudo aplicar la acción del aviso', e),
      );
    });

    await this.ensurePermissions();
  }

  /**
   * Botones del aviso de riego (un toque en el cuerpo solo abre la app). El aviso trae su día y el agua que recomendó:
   * "Ya regué" anota ese riego en ese día, aunque se toque después; "Regar" empieza el cronómetro, que lo anota solo.
   */
  private async onAction(actionId: string, notification: LocalNotificationSchema): Promise<void> {
    const extra = (notification.extra ?? {}) as Partial<AlertExtra>;
    const today = toISODate(new Date());
    if (actionId === ACTION_WATER) return this.onWater();
    if (actionId === ACTION_DONE) await this.engine.registerIrrigation({ source: 'notification', date: extra.date, mm: extra.mm });
    else if (actionId === ACTION_SNOOZE && (extra.date ?? today) === today) await this.engine.snoozeToday();
    else return;
    await this.reschedule();
  }

  /** Permisos actuales, sin pedirlos. null fuera del teléfono. */
  async checkStatus(): Promise<PermissionStatus | null> {
    if (!Capacitor.isNativePlatform()) return null;
    const perm = await LocalNotifications.checkPermissions();
    return { notifications: perm.display === 'granted', exactAlarms: await this.exactAlarmsAllowed() };
  }

  /**
   * Alarmas exactas permitidas. Si la función no existe en este Android (anterior a 12, donde no hace falta el
   * permiso) se da por permitida; ante otro error, null: no se pudo comprobar.
   */
  private async exactAlarmsAllowed(): Promise<boolean | null> {
    try {
      return (await LocalNotifications.checkExactNotificationSetting()).exact_alarm === 'granted';
    } catch (e) {
      return (e as { code?: string })?.code === 'UNIMPLEMENTED' ? true : null;
    }
  }

  /** Aviso de prueba en 5 s, por el mismo canal que el aviso de la mañana. */
  async sendTest(): Promise<boolean> {
    if (!Capacitor.isNativePlatform()) return false;
    await LocalNotifications.schedule({
      notifications: [
        {
          id: NOTIF_ID_TEST,
          title: '🧪 Prueba de aviso',
          body: 'Si ves esto, los avisos de riego funcionan.',
          channelId: CHANNEL.morning,
          isExactNotification: (await this.exactAlarmsAllowed()) !== false,
          schedule: { at: new Date(Date.now() + 5_000), allowWhileIdle: true },
        },
      ],
    });
    return true;
  }

  async ensurePermissions(): Promise<PermissionStatus> {
    if (!Capacitor.isNativePlatform()) return { notifications: false, exactAlarms: false };
    let perm = await LocalNotifications.checkPermissions();
    if (perm.display !== 'granted') perm = await LocalNotifications.requestPermissions();
    return { notifications: perm.display === 'granted', exactAlarms: await this.exactAlarmsAllowed() };
  }

  /** Abre la pantalla del sistema "Alarmas y recordatorios" (Android 12+). */
  async requestExactAlarms(): Promise<void> {
    if (Capacitor.isNativePlatform()) await LocalNotifications.changeExactNotificationSetting();
  }

  /** Deja programados los avisos de los próximos días según el plan vigente y quita los que ya no corresponden. */
  async reschedule(): Promise<void> {
    if (!Capacitor.isNativePlatform()) return;
    let plan: Plan;
    try {
      plan = await this.engine.plan();
    } catch {
      return; // sin clima ni caché: se conservan las alertas ya programadas
    }
    await LocalNotifications.cancel({ notifications: plan.cancel.map((id) => ({ id })) });
    await LocalNotifications.removeDeliveredNotificationsById({ ids: plan.cancel });
    if (!plan.notifications.length) return;
    // Sin permiso de alarmas exactas se programan igual (pueden llegar tarde). Pedirlas exactas sin el permiso abriría
    // la pantalla de Android para darlo, cada vez: eso queda en Ajustes, cuando el usuario quiera.
    const exact = (await this.exactAlarmsAllowed()) !== false;
    await LocalNotifications.schedule({
      notifications: plan.notifications.map((n) => ({
        id: n.id,
        title: n.title,
        body: n.body,
        largeBody: n.body,
        channelId: n.channelId,
        actionTypeId: n.actions ? ACTION_TYPE_ID : undefined,
        extra: { date: n.date, mm: n.mm } satisfies AlertExtra,
        isExactNotification: exact,
        schedule: { at: n.at, allowWhileIdle: true },
      })),
    });
  }

  /** Avisos del cronómetro de riego: reemplazan a los que hubiera (sin ninguno, solo los quita). */
  async setWateringAlerts(alerts: WateringAlert[]): Promise<void> {
    if (!Capacitor.isNativePlatform()) return;
    const ids = Array.from({ length: MAX_PARTS + 1 }, (_, i) => TIMER_ALERT_ID + i);
    await LocalNotifications.cancel({ notifications: ids.map((id) => ({ id })) });
    await LocalNotifications.removeDeliveredNotificationsById({ ids });
    if (!alerts.length) return;
    const exact = (await this.exactAlarmsAllowed()) !== false;
    await LocalNotifications.schedule({
      notifications: alerts.map((a) => ({
        id: TIMER_ALERT_ID + (a.part ?? 0),
        title: a.title,
        body: a.body,
        channelId: CHANNEL.timer,
        isExactNotification: exact,
        schedule: { at: new Date(a.at), allowWhileIdle: true },
      })),
    });
  }
}
