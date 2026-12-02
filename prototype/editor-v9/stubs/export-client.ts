// v9 stub: audio and MP4 export run in the app, not in the prototype.
const no = (): never => { throw new Error('Runs in the app'); };
export const exportWav = no, measureInWorker = no, exportWavStream = no, exportStems = no, pickStemsFile = no, planStems = no;
export const canSaveToDisk = () => false;
