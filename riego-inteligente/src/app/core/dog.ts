// El perrito del jardín: pasea por el pasto de la app y del widget, y contesta al tocarlo. Cómo se llama y su raza o color se
// eligen en Ajustes.
import type { Mood } from './lawn-mood';
import type { DogCoat, Settings } from './models';

export const DOG_COATS: { value: DogCoat; label: string }[] = [
  { value: 'bulldog', label: 'Bulldog francés' },
  { value: 'brown', label: 'Café' },
  { value: 'golden', label: 'Dorado' },
  { value: 'black', label: 'Negro' },
  { value: 'white', label: 'Blanco' },
  { value: 'spotted', label: 'Manchado' },
];
export const DEFAULT_COAT: DogCoat = 'bulldog';
export const DOG_NAME_MAX = 12;

/** Anda como el pasto: triste si tiene sed, dormido si duerme. */
export type DogMood = 'happy' | 'sad' | 'sleep';
export const dogMood = (lawn: Mood | 'sleep'): DogMood =>
  lawn === 'sleep' ? 'sleep' : lawn === 'thirsty' || lawn === 'wilted' ? 'sad' : 'happy';

export interface Dog {
  /** '' si no se indicó. */
  name: string;
  coat: DogCoat;
}

/** El perrito que se muestra, o null si se quitó en Ajustes. */
export function dogOf(settings: Pick<Settings, 'dog'>): Dog | null {
  const dog = settings.dog;
  if (dog?.hidden) return null;
  const coat = DOG_COATS.some((c) => c.value === dog?.coat) ? dog!.coat! : DEFAULT_COAT;
  return { name: (dog?.name ?? '').trim().replace(/\s+/g, ' ').slice(0, DOG_NAME_MAX).trim(), coat };
}

/** Lo que dice al tocarlo, en orden (dormido, nada). Cortas: en el widget van en una línea. */
export function dogLines({ name }: Pick<Dog, 'name'>, mood: DogMood): string[] {
  if (mood === 'sleep') return [];
  if (mood === 'sad') return ['El pasto tiene sed…', 'Riega el pasto, porfa.', 'Así no puedo jugar.', 'Mmm… estoy triste.'];
  return ['¡Guau, guau!', '¿Jugamos?', name ? `¡Soy ${name}!` : '¡Guau!', 'Yo cuido el pasto.'];
}
