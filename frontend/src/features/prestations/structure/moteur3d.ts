/** Tout ce qui dépend de three : chargé à la demande, dans un morceau à part que le service
 *  worker ne précache pas (`vite.config.ts` le reconnaît à ce nom). */
export { liberer, lireScene } from "./scenePlan";
export { Vue3D } from "./Vue3D";
