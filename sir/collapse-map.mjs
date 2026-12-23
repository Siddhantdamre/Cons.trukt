// Hand-checked OIICS 2.01 -> 3.x mapping for cave-ins, by the code definitions in the two manuals:
//   2.01 651 "Excavation or trenching cave-in"        -> 3.x 632 "Collapse, engulfment open trench or excavation"
//   2.01 656 "Engulfment in other collapsing material" -> 3.x 633 "Collapse, engulfment loose materials or liquids"
// Other 2.01 collapse codes (650, 655, 659) mix structures and equipment and are not mapped.
export const COLLAPSE_MAP = { "651": "632", "656": "633" };
