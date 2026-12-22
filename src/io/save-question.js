// Whether a Save Changes question is open, so AutoSave (drawings, SI projects, the SI Word
// snapshot) waits: it would otherwise save the changes the person may answer Don't Save for.
// Its own module, with nothing of the window, so the SI modules tested under Node can use it.
/** How many Save Changes questions are open (the system's own dialog, which no dialog element shows). */
let saveQuestions = 0;
/** A Save Changes question is open: AutoSave waits. */
export function saveQuestionOpen() {
    return saveQuestions > 0;
}
/**
 * Hold AutoSave off as if a Save Changes question were open, until the returned function is called:
 * for each question, and for closing the window, whose questions are answered one tab at a time (a
 * later tab's Save As dialog is open after an earlier tab's Don't Save, which takes effect only at the end).
 */
export function holdSaveQuestion() {
    saveQuestions++;
    let done = false;
    return () => { if (!done) {
        done = true;
        saveQuestions--;
    } };
}
