// Novedades de cada entrega, en palabras de quien usa la app. La más nueva va primero, con el número que sigue: la app
// la muestra una vez al estrenarla y quedan todas en Ajustes → Novedades.

export interface ChangeNote {
  /** Un emoji que la represente. */
  icon: string;
  title: string;
  text: string;
}

export interface Edition {
  /** Número correlativo (no es el de la versión, que lo pone GitHub al publicar). */
  id: number;
  title: string;
  notes: ChangeNote[];
}

export const EDITIONS: readonly Edition[] = [
  {
    id: 7,
    title: 'Aprende a qué hora riegas',
    notes: [
      {
        icon: '🔔',
        title: 'Te avisa a tu hora',
        text: 'Si sueles regar a las 22:00, el aviso llega a esa hora y con los minutos de ese momento.',
      },
      {
        icon: '💧',
        title: 'Un toque y se anota solo',
        text: 'Toca «Regar» en el aviso: corre el cronómetro, te dice cuándo cerrar la llave y anota el riego con su hora.',
      },
      {
        icon: '🕙',
        title: 'Tu hora de siempre',
        text: 'Al anotar un riego de ayer, la app propone la hora en que sueles regar.',
      },
    ],
  },
  {
    id: 6,
    title: 'La hora del riego cuenta',
    notes: [
      {
        icon: '🌙',
        title: 'Regar de noche se calcula bien',
        text: 'El pasto gasta agua con el sol. Si riegas a las 22:00, lo de ese día ya se gastó: al otro día no se descuenta de nuevo.',
      },
      {
        icon: '🕙',
        title: 'Anota la hora',
        text: 'En «Ya regué» elige Temprano, Mediodía, Tarde, Noche o la hora exacta, también de ayer.',
      },
      {
        icon: '💧',
        title: 'Minutos al momento',
        text: 'Lo recomendado incluye lo que el pasto ya gastó hoy: en la noche son más minutos que en la mañana.',
      },
    ],
  },
  {
    id: 5,
    title: 'Actualizar con un toque',
    notes: [
      {
        icon: '🚀',
        title: 'Más fácil de actualizar',
        text: 'Toca el aviso de versión nueva: la app la baja, la comprueba y abre el instalador.',
      },
      {
        icon: '🌙',
        title: 'Noche en el widget',
        text: 'Desde las 21:00 salen la luna y las estrellas, y el jardín duerme hasta el amanecer.',
      },
      { icon: '✨', title: 'Novedades', text: 'Después de cada actualización verás aquí lo que cambió.' },
    ],
  },
  {
    id: 4,
    title: 'Tu perrito en el jardín',
    notes: [
      { icon: '🐶', title: 'Pasea y juega', text: 'Tócalo y salta o persigue su cola, en la app y en el widget.' },
      { icon: '💧', title: 'Acompaña al pasto', text: 'Si el pasto tiene sed se pone triste, y al regar vuelve a estar feliz.' },
    ],
  },
  {
    id: 3,
    title: 'Racha, zonas y clima',
    notes: [
      { icon: '🔥', title: 'Racha y logros', text: 'Cada día sin que el pasto pase sed suma, y el jardín florece.' },
      { icon: '⛅', title: 'Sol y sombra por separado', text: 'Cada zona del pasto con sus propios minutos.' },
      { icon: '🌡️', title: 'Clima para el pasto', text: 'La mejor hora para regar y avisos de heladas, calor extremo y hongos.' },
    ],
  },
  {
    id: 2,
    title: 'Widget con vida',
    notes: [
      { icon: '📱', title: 'Se mueve y responde', text: 'El jardín en tu pantalla de inicio, con el agua que queda en el suelo.' },
      { icon: '⏱️', title: 'Regar desde el widget', text: 'Un cronómetro con pausa que anota el riego al terminar.' },
    ],
  },
  {
    id: 1,
    title: 'Diseño nuevo',
    notes: [
      { icon: '🌱', title: 'Un jardín animado', text: 'El cielo cambia con la hora y el clima, y arriba está la respuesta del día.' },
    ],
  },
];

/**
 * Lo que falta por contar. `seen`: la última entrega que se mostró, o null si nunca (la app viene de antes de que
 * existieran las novedades: solo se cuenta la última).
 */
export function unseenEditions(seen: number | null, editions: readonly Edition[] = EDITIONS): Edition[] {
  return seen === null ? editions.slice(0, 1) : editions.filter((e) => e.id > seen);
}
