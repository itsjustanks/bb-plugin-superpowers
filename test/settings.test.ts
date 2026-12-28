import { describe, expect, it } from "vitest";

import { parseSettings, SETTINGS } from "../lib/settings";

describe("parseSettings", () => {
  it("starts grouped by project and keeps the user’s explicit folder or flat list choice", () => {
    expect(SETTINGS.projects.default).toBe("Project channels");
    expect(parseSettings({}).projects).toBe("channels");
    expect(parseSettings({pinsOutsideProjects:true}).pinsOutsideProjects).toBe(true);
    expect(parseSettings({projects:"Folders"}).projects).toBe("tabs");
    expect(parseSettings({projects:"Off"}).projects).toBe("off");
  });
  it("maps stored option labels to ids and defends against junk", () => {
    expect(parseSettings({expandChildren:false}).expandChildren).toBe(false);
    expect(parseSettings(undefined)).toEqual({
      assistantThreadId: "",
      groupProviderSwitches: true,
      language: "auto",
      projects: "channels",
      pinsOutsideProjects: false,
      folderLayout: "tabs",
      phoneFolderLayout: "tabs",
      folderNames: true,
      density: "comfortable",
      avatar: "letter",
      mainChats: false,
      alphabeticalPins: false,
      compactSearch: false,
      childProviders: false,
      stickyHeadings: true,
      sectionFolders: true,
      archiveFolder: true,
      foldChildren: true,
      expandChildren: true,
      hideQuietAfterDays: 0,
    });
    expect(
      parseSettings({
        language: "Русский",
        projects: "List headers",
        density: "Compact",
        avatar: "Icon from the title",
        phoneFolderLayout: "Same as on wider screens",
        archiveFolder: false,
        hideQuietAfterDays: 7.6,
      }),
    ).toMatchObject({
      language: "ru",
      projects: "headers",
      density: "compact",
      avatar: "icon",
      phoneFolderLayout: "same",
      archiveFolder: false,
      hideQuietAfterDays: 8,
    });
    expect(parseSettings({ language: "Klingon", hideQuietAfterDays: -3, foldChildren: "yes" })).toMatchObject({
      language: "auto",
      hideQuietAfterDays: 0,
      foldChildren: true,
      expandChildren: true,
    });
  });
});

describe("legacy option labels", () => {
  it("still reads the 0.1 label of the Folders option", () => {
    expect(parseSettings({ projects: "Folder tabs" }).projects).toBe("tabs");
  });
});
