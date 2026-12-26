import type { TurboModule } from 'react-native';
import { TurboModuleRegistry } from 'react-native';

export interface Spec extends TurboModule {
  start(): number[];
  event(id: number, phase: number, x: number, y: number): number[];
}

export default TurboModuleRegistry.get<Spec>('OxideNativeCxx');
