/**
 * The timeline strip (phase 2): the React component, its canvas drawing for other boards (Music
 * draws its ruler, sections and chord strips with these), and the pure layout and sections model.
 */
export {
  BAND,
  GUTTER,
  STRIPS,
  TimelineStrip,
  type RowCtx,
  type StripApi,
  type StripRow,
  type StripState,
} from './TimelineStrip';
export {
  DRAWN,
  MONO,
  beginLabels,
  drawBlocks,
  drawGutter,
  drawHeld,
  drawLabel,
  drawPlayhead,
  drawRuler,
  drawSections,
  hitAt,
  readColors,
  type BlocksOptions,
  type Drawn,
  type HeldStyle,
  type Hit,
  type KeyMark,
  type StripColors,
} from './draw';
export {
  barBeat,
  barSec,
  beatSec,
  fitLabel,
  groupForms,
  layoutBlocks,
  linearAxis,
  pad2,
  rulerTicks,
  snapTime,
  timeLabel,
  wordForms,
  type Axis,
  type LaidBlock,
  type Measure,
  type Tempo,
  type TimelineBlock,
} from './layout';
export {
  isMarker,
  moveSection,
  nameSection,
  removeSection,
  sectionEdit,
  sectionsOf,
  snapSection,
  tempoOf,
  type Section,
} from './sections';
