# Views for results

Use the smallest layout that answers the question. All examples are fictional. Replace the samples with observed data. Omit unknown fields. Never invent numbers, links or completed steps to fill a layout.

## Access checks

Show the environment, the permissions actually checked and the remaining test. A page loading, a role assignment, delivery of a code and a successful sign-in are separate observations. State who verified each one. Preserve known warnings about shared data. If a draft was mentioned earlier, report its state only when relevant. Leave out login and editor links unless the user requests them.

```ui
Card("Access review", [
  List([
    {title: "Roles", detail: "The test workspace lists two reviewers and one editor.", value: Badge("Checked", tone: "good")},
    {title: "Login page", detail: "The email form appeared in a signed-out browser.", value: Badge("Loaded", tone: "good")},
    {title: "Sign-in", detail: "No tester has confirmed receiving a code or signing in.", value: Badge("Unverified", tone: "warn")}
  ]),
  Details("Next check", [Text("Ask a reviewer to confirm they can open a test record and cannot edit it.")])
])
```

## Priority list

Start with what is actionable. Use readable titles, a short reason and a next move. Keep secondary detail one tap away. Show the scope if the source is partial.

```ui
Card("Launch review", [
  List([
    {title: "Confirm accessibility copy", detail: "The reviewer needs the description for the hero image.", value: Badge("Blocked", tone: "warn")},
    {title: "Review phone layout", detail: "The narrow preview is ready for review.", value: Badge("Ready", tone: "info")}
  ]),
  Details("Completed", [Text("The desktop layout passed keyboard checks.")])
])
```

## A decision

Name the recommendation and its main trade-off. Compare alternatives against the same criteria. Keep these controls local. For an actual user decision follow BB’s choice or form instructions separately.

```ui
Card("Choose a delivery window", [
  Callout("Thursday allows a full proof check and still meets the printer’s deadline.", title: "Thursday", tone: "good"),
  Tabs(["Thursday", "Wednesday"], [
    KeyValue({Review: "Full day", Delivery: "Friday", Risk: "No spare day for reprints"}),
    KeyValue({Review: "Two hours", Delivery: "Thursday", Risk: "Late edits may miss the proof"})
  ])
])
```

## Numbers over time

Label the time period, units and source. Say what changed in plain language. Keep the exact values available. For private data use the authorized in-chat evidence or a permission-safe data file. Avoid exporting it to a hosted dashboard.

```ui
Card("Weekly orders", [
  Metric("Week 4", "124", note: "12 more than week 3", tone: "good"),
  Chart("bar", ["W1", "W2", "W3", "W4"], [96, 105, 112, 124], unit: "orders"),
  Details("Source and values", [KeyValue({"Week 1": 96, "Week 2": 105, "Week 3": 112, "Week 4": 124}), Text("Illustrative order report")])
])
```

## Follow-through

For an update, start with what changed since the previous answer. Keep decisions, blockers and remaining checks visible. Distinguish provider reports from verified outcomes. For a release with real hashes use `Provenance`. For a visual change use `Compare` with the real pair. Use a link only as supporting evidence.

```ui
Card("Proof run", [
  Progress(2, 4, label: "Checks passed"),
  Steps([
    {title: "Build", status: "done"},
    {title: "Keyboard navigation", status: "done"},
    {title: "Phone layout", status: "current", detail: "Checking the narrow drawer"},
    {title: "Publish", status: "blocked", detail: "Waiting for phone checks"}
  ])
])
```
