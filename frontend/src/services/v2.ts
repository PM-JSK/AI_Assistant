import {createSimulationAdapter} from '../mocks/v2';
import type {V2Dependencies,V2Services} from '../types/v2';
export function createV2Services(deps:V2Dependencies):V2Services{return createSimulationAdapter(deps)}
