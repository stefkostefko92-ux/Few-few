// icons.mjs — по една линейна икона за всяка индустрия (картите в хъба): PNG маска (никога SVG), currentColor.
const w = (k) => `<span class="ico ico-demo ico-demo-${k}" aria-hidden="true"></span>`;
export const DEMO_ICONS = {
  wrench: w("wrench"),
  dumbbell: w("dumbbell"),
  chair: w("chair"),
  scales: w("scales"),
  scissors: w("scissors"),
  bell: w("bell"),
  calc: w("calc"),
  car: w("car"),
  hanger: w("hanger"),
  bag: w("bag"),
  tooth: w("tooth"),
  fork: w("fork"),
  key: w("key"),
  hardhat: w("hardhat"),
  burger: w("burger"),
};
