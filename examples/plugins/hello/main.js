const yesNo = (value) => (value ? "yes" : "no");

clumsy.commands.register("describe", async ({ document }) => {
  if (!document) {
    await clumsy.ui.message("There's no document in this tab.");
    return;
  }
  const lines = [
    `Name: ${document.name}`,
    `Kind: ${document.kind}`,
    `Pages: ${document.pageCount}`,
    `Unsaved changes: ${yesNo(document.edited)}`,
    `Password: ${yesNo(document.protected)}`,
    `Digitally signed: ${yesNo(document.signed)}`,
    `Form: ${yesNo(document.hasForm)}`,
    `Attachments: ${yesNo(document.hasAttachments)}`,
    `Scripts: ${yesNo(document.hasScripts)}`,
  ];
  console.log("Described", document.name);
  await clumsy.ui.message(lines.join("\n"));
});

clumsy.commands.register("note", async ({ document }) => {
  if (!document) {
    return;
  }
  const notes = (await clumsy.storage.get("notes")) ?? {};
  const answer = await clumsy.ui.form({
    title: "Leave a Note",
    text: `Shown in a bar under “${document.name}” while it's open in this window.`,
    submit: "Save Note",
    fields: [
      { type: "multiline", name: "note", label: "Note", value: notes[document.key] ?? "", required: true },
      { type: "checkbox", name: "remember", label: "Remember it for this file", value: true },
    ],
  });
  if (!answer) {
    return;
  }
  if (answer.remember) {
    await clumsy.storage.set("notes", { ...notes, [document.key]: answer.note });
  }
  clumsy.ui.bar(document.key, { text: answer.note, actions: [{ title: "Edit", command: "note" }, { title: "Clear", command: "clear-note" }] });
});

clumsy.commands.register("clear-note", async ({ document }) => {
  if (!document) {
    return;
  }
  const { [document.key]: removed, ...notes } = (await clumsy.storage.get("notes")) ?? {};
  await clumsy.storage.set("notes", notes);
  clumsy.ui.bar(document.key, null);
});

clumsy.commands.register("count", async () => {
  const progress = clumsy.ui.progress("Counting to three");
  try {
    for (let second = 1; second <= 3; second += 1) {
      await clumsy.wait(1000);
      console.log(second);
    }
  } finally {
    progress.done();
  }
  await clumsy.ui.message(`Done. This run's id was ${clumsy.randomId()}.`);
});
