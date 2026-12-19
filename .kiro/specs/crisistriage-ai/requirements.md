# Requirements Document

## Introduction

During a flood, WhatsApp groups and social media fill with panicked, unstructured messages. Volunteers cannot read hundreds of them fast enough, so urgent rescues are missed and help is duplicated. CrisisTriage AI turns a pasted emergency message into a structured, prioritized card on a shared Live Relief Board. Coordinators see what is needed, where, and how urgent it is, and can claim a task so two teams do not go to the same place.

Hackathon track: Community-Led Crisis Response (helping volunteers and people in need find each other in the first hours of a flood). Submission deadline: Saturday 19 Dec 2026, 3:30 pm MYT. Build time is about 4 hours for a team of 4.

Users:
- Coordinator or volunteer (main user): pastes messages, reads the board, filters it and claims tasks.
- Judge: pastes a message or loads a sample and sees the result immediately, with no login or setup.

Scope:
- Must have: Requirements 1 to 14 and 16 to 20 (paste and triage, sample button, shared Live Relief Board, filters, claim/assign, non-functional requirements, AI provider, submission).
- Should have (optional, only if all must-have items work): Requirements 15, 21 and 22 (duplicate merging, supply-to-request matching, map pin).
- Out of scope: real WhatsApp or social media integration, user accounts and login, real-time GPS tracking, dispatching or contacting anyone, and anything involving real personal data.

## Glossary

- **CrisisTriage_App**: The web application, comprising the browser front end and the server back end.
- **Input_Panel**: The left panel containing the message text box, the "Load Sample Flood Alert" button and the "Triage" button.
- **Relief_Board**: The right panel showing one card per report, shared by all users.
- **Card**: A single structured report on the Relief_Board.
- **Report**: One separate emergency message or request found within pasted text.
- **Extractor**: The server function `extractIncident(text)` through which all AI calls are made.
- **AI_Provider**: The OpenAI-compatible language model service called by the Extractor. The default is Nebius Token Factory at https://api.tokenfactory.nebius.com/v1.
- **Type**: One of Rescue, Supply Offer, Shelter, Medical.
- **Urgency**: One of Critical, High, Medium.
- **Confidence**: A per-field value of "confident" or "unverified".
- **Unverified_Marker**: A visible indicator on a Card field whose Confidence is "unverified".
- **Sample_Message**: A built-in, realistic, messy flood message. The set covers a rescue, a supply offer, a shelter and a medical need.
- **Saved_Result**: A pre-stored extraction result for a Sample_Message, used when the AI_Provider is unavailable.
- **Parse_Failure_Card**: A Card labelled "could not parse" that shows the original text.
- **Claim**: An assignment of a Card to a volunteer or team name, with a timestamp.
- **Shared_Store**: The server-side database holding Cards and Claims, accessible from all devices.
- **Coordinator**: Any user who releases a Claim or marks a Card as resolved. No login is required.
- **Open_Count**: The number of Cards that are not claimed and not resolved.
- **Claimed_Count**: The number of Cards that are claimed and not resolved.
- **Filter**: A board view selection: All, Critical Rescue, Supplies Available, Claimed, or Unclaimed.

## Requirements

### Requirement 1: Paste and Triage Input

**User Story:** As a volunteer, I want to paste an emergency message into a text box, so that I can have it triaged without retyping.

#### Acceptance Criteria

1. THE Input_Panel SHALL display a text box that accepts pasted emergency messages.
2. THE Input_Panel SHALL display a "Triage" button that submits the text box content.
3. IF the text box content is empty or contains only whitespace when the "Triage" button is activated, THEN THE CrisisTriage_App SHALL reject the submission and display a message stating that a message is required.
4. THE CrisisTriage_App SHALL accept messages in English, Malay and mixed English-Malay, including messages with typos and missing details.
5. WHEN a pasted block contains several separate Reports, THE Extractor SHALL produce one Card per Report.

### Requirement 2: Load Sample Messages

**User Story:** As a judge, I want to load a realistic sample with one click, so that I can see the app work without writing my own message.

#### Acceptance Criteria

1. THE Input_Panel SHALL display a "Load Sample Flood Alert" button.
2. WHEN the "Load Sample Flood Alert" button is activated, THE Input_Panel SHALL fill the text box with a Sample_Message.
3. THE CrisisTriage_App SHALL provide Sample_Messages covering a rescue, a supply offer, a shelter and a medical need.

### Requirement 3: Structured Extraction

**User Story:** As a coordinator, I want each report broken into consistent fields, so that I can scan what is needed, where, and how urgent it is.

#### Acceptance Criteria

1. THE Extractor SHALL return, for each Report, the fields Type, Urgency, Location, People count, Needed action, Confidence per field, and Original text.
2. THE Extractor SHALL return Location as the text written in the message.
3. THE Extractor SHALL return People count as a number or the value "unknown".
4. THE Extractor SHALL return Needed action as a short plain sentence.
5. THE Extractor SHALL return Original text that matches the submitted message text of the Report when both are compared case-insensitively, ignoring punctuation and with whitespace collapsed.
6. THE Extractor SHALL request a fixed output structure from the AI_Provider.

### Requirement 4: No Invented Details

**User Story:** As a coordinator, I want the AI to avoid inventing details, so that I do not send help based on false information.

#### Acceptance Criteria

1. IF a location is not present in the message, THEN THE Extractor SHALL set Location to "unknown" and Confidence for Location to "unverified".
2. IF a people count is not present in the message, THEN THE Extractor SHALL set People count to "unknown" and Confidence for People count to "unverified".
3. THE Extractor instructions to the AI_Provider SHALL direct the AI_Provider to leave absent details as "unknown".

### Requirement 5: Urgency Rules

**User Story:** As a coordinator, I want urgency assigned by clear rules, so that the most dangerous situations rise to the top.

#### Acceptance Criteria

1. THE Extractor instructions SHALL define Urgency Critical as people trapped, rising water, children or elderly in danger, or a medical emergency.
2. THE Extractor instructions SHALL define Urgency High as people stranded but not in immediate danger, or urgent shortages.
3. THE Extractor instructions SHALL define Urgency Medium as every Report that is neither Critical nor High.

### Requirement 6: Resilience to Bad AI Output

**User Story:** As a user, I want the app to keep working when the AI returns bad output, so that I never see a crash or blank screen.

#### Acceptance Criteria

1. IF the AI_Provider output does not match the fixed structure, THEN THE Extractor SHALL retry the call once.
2. IF the retried AI_Provider output does not match the fixed structure, THEN THE CrisisTriage_App SHALL create a Parse_Failure_Card showing the original text.
3. IF an extraction error occurs, THEN THE CrisisTriage_App SHALL display an error message and keep the Relief_Board visible.

### Requirement 7: Loading Feedback

**User Story:** As a user, I want feedback while extraction runs, so that I know the app is working.

#### Acceptance Criteria

1. WHEN the "Triage" button is activated with valid text, THE Input_Panel SHALL display a loading state until extraction completes or fails.
2. THE Extractor SHALL complete a typical single-message extraction in about 2 to 3 seconds.

### Requirement 8: Prioritized Relief Board

**User Story:** As a coordinator, I want a prioritized shared board, so that I can see the most urgent needs first.

#### Acceptance Criteria

1. THE Relief_Board SHALL display one Card per Report.
2. THE Relief_Board SHALL sort Cards with Critical Urgency above High, and High above Medium, and within the same Urgency with the newest Card first.
3. THE Relief_Board SHALL color-code each Card by Urgency (Critical, High, Medium).
4. THE Relief_Board SHALL display the Type of each Card as a text label with an icon, in addition to color.
5. THE Relief_Board SHALL display the Urgency of each Card as text, in addition to color.
6. THE Relief_Board SHALL display the Open_Count and the Claimed_Count.

### Requirement 9: Card Details

**User Story:** As a coordinator, I want each card to show the key details and the original message, so that I can act and verify.

#### Acceptance Criteria

1. THE Card SHALL display Type, Urgency, Location, People count, Needed action and claim status.
2. WHEN a user expands a Card, THE Card SHALL display the Original text.
3. WHILE a field has Confidence "unverified", THE Card SHALL display an Unverified_Marker next to that field.

### Requirement 10: Card Editing

**User Story:** As a coordinator, I want to edit card fields, so that I can correct AI mistakes.

#### Acceptance Criteria

1. WHEN a user edits a Card field and saves, THE CrisisTriage_App SHALL store the new value in the Shared_Store.
2. WHEN a user saves an edited field, THE CrisisTriage_App SHALL update the Card on the Relief_Board for all users.

### Requirement 11: Board Filters

**User Story:** As a coordinator, I want to filter the board, so that I can focus on what matters now.

#### Acceptance Criteria

1. THE Relief_Board SHALL provide the Filters All, Critical Rescue, Supplies Available, Claimed and Unclaimed.
2. WHEN a user selects a Filter, THE Relief_Board SHALL display only the Cards matching that Filter.
3. WHILE a Filter is active, THE Relief_Board SHALL display that Filter button in a visibly highlighted style.
4. IF no Card matches the active Filter, THEN THE Relief_Board SHALL display a friendly "nothing here" message.

### Requirement 12: Claim a Task

**User Story:** As a volunteer, I want to claim a task under my name or team, so that other teams do not go to the same place.

#### Acceptance Criteria

1. THE Card SHALL display a "Claim" button.
2. WHEN a user activates the "Claim" button and enters a name or team name, THE CrisisTriage_App SHALL store the Claim with the name and a timestamp.
3. WHILE a Card is claimed, THE Card SHALL display "Claimed by [name]" with the Claim time.
4. WHILE a Card is claimed, THE Card SHALL disable the "Claim" button for all users.

### Requirement 13: Shared Claims Across Devices

**User Story:** As a volunteer on another device, I want to see the same claims, so that we do not double up.

#### Acceptance Criteria

1. THE CrisisTriage_App SHALL store Cards and Claims in the Shared_Store rather than in a single browser.
2. THE Relief_Board SHALL show the same Cards and Claims to users on different devices.
3. THE Relief_Board SHALL refresh from the Shared_Store automatically every few seconds and after each user action.
4. IF two users claim the same Card at the same moment, THEN THE CrisisTriage_App SHALL accept the first Claim and reject the second with a clear message that the Card is already claimed.

### Requirement 14: Release and Resolve

**User Story:** As a coordinator, I want to release a claim or mark a task resolved, so that the board reflects the real situation.

#### Acceptance Criteria

1. WHEN a Coordinator releases a Claim, THE CrisisTriage_App SHALL return the Card to unclaimed status and re-enable the "Claim" button.
2. WHEN a Coordinator marks a Card as resolved, THE CrisisTriage_App SHALL set the Card status to resolved and exclude the Card from the Open_Count and Claimed_Count.

### Requirement 15: Duplicate Merging (Optional, Should-have)

**User Story:** As a coordinator, I want duplicate reports merged into one card, so that the board is not cluttered.

#### Acceptance Criteria

1. WHERE duplicate merging is implemented, WHEN a new Report matches an existing Card by Type and Location, THE CrisisTriage_App SHALL merge the Report into the existing Card instead of creating a new Card.

### Requirement 16: Outage Fallback and Board Speed

**User Story:** As a user, I want the app to stay usable when the AI is down, so that the demo never fails.

#### Acceptance Criteria

1. IF the AI_Provider call fails and the submitted text matches a Sample_Message, THEN THE CrisisTriage_App SHALL create Cards from the Saved_Result for that Sample_Message.
2. IF the AI_Provider call fails and the submitted text does not match a Sample_Message, THEN THE CrisisTriage_App SHALL display a clear error message and keep the submitted text in the text box.
3. THE CrisisTriage_App SHALL load the Relief_Board in under 3 seconds.

### Requirement 17: Usability and Accessibility

**User Story:** As a user on any device, I want a readable, accessible interface, so that I can use it on a phone or laptop without instructions.

#### Acceptance Criteria

1. THE CrisisTriage_App SHALL render usable layouts on phone and laptop screen sizes.
2. THE CrisisTriage_App SHALL provide readable text and touch targets of at least 44 by 44 CSS pixels.
3. THE CrisisTriage_App SHALL use color combinations meeting a contrast ratio of at least 4.5:1 for text.
4. THE CrisisTriage_App SHALL make all buttons operable by keyboard.
5. THE CrisisTriage_App SHALL provide text labels in addition to color for Type and Urgency.

### Requirement 18: Security, Privacy and Cost

**User Story:** As the project owner, I want secrets, input and output handled safely, so that the demo is secure and low cost.

#### Acceptance Criteria

1. THE CrisisTriage_App SHALL store the AI_Provider key only on the server in an environment variable.
2. THE CrisisTriage_App SHALL exclude the AI_Provider key from browser responses and from the Git repository.
3. IF a submitted message exceeds the maximum input length, THEN THE CrisisTriage_App SHALL reject the message with a clear message stating the limit.
4. THE CrisisTriage_App SHALL treat AI_Provider output as untrusted text and render the output with HTML escaping.
5. THE CrisisTriage_App SHALL rate-limit extraction requests per client.
6. IF a client exceeds the rate limit, THEN THE CrisisTriage_App SHALL reject the request with a clear message to retry later.
7. THE CrisisTriage_App SHALL display a notice that the app must not be used with real personal details until proper data handling exists.
8. THE CrisisTriage_App SHALL use only fake data in the demo and in the repository.

### Requirement 19: AI Provider and Model Selection

**User Story:** As a developer, I want a single AI entry point and a tested model, so that provider changes are easy and accuracy is good.

#### Acceptance Criteria

1. THE CrisisTriage_App SHALL default to Nebius Token Factory as the AI_Provider.
2. THE CrisisTriage_App SHALL route all AI_Provider calls through the Extractor.
3. THE CrisisTriage_App SHALL allow a change of AI_Provider or model by changing one line of configuration or code.
4. WHEN selecting the model, THE development team SHALL test two or three instruct models on the Sample_Messages, including a Malay message, and choose the best balance of accuracy and speed.
5. IF the first small test call to Nebius fails with a billing error, THEN THE development team SHALL ask an organizer to unlock billing and use a backup AI_Provider in the meantime.

### Requirement 20: Hackathon Submission

**User Story:** As a hackathon team, I want a complete submission, so that the project is judged before the deadline.

#### Acceptance Criteria

1. THE team SHALL file the submission before 3:30 pm MYT on Saturday 19 Dec 2026.
2. THE submission SHALL include the project name, a one-line summary, a description, and the Track "Community-Led Crisis Response".
3. THE submission SHALL include a public GitHub repository containing no secrets.
4. THE submission SHALL list the tools used: Nebius, the model name, the web framework, the database and Kiro.
5. THE submission SHALL include a public or unlisted YouTube demo video of 2 to 3 minutes showing who the app helps, the main task working, and the tools named.
6. THE team SHALL check the demo video in a private browser window before submission.
7. THE team SHALL set a team name and accept the team terms at https://build.theconfidentmuslim.app/team.
8. THE team SHALL deploy the CrisisTriage_App at a public link.
9. THE team SHALL reserve at least 45 minutes for the README, team name and terms, demo video and submission.

### Requirement 21: Supply-to-Request Matching (Optional, Should-have)

**User Story:** As a coordinator, I want supply offers matched to nearby requests, so that resources reach people who need them.

#### Acceptance Criteria

1. WHERE supply-to-request matching is implemented, WHEN a Supply Offer Card and a request Card share a matching Location, THE Relief_Board SHALL display the match on both Cards.

### Requirement 22: Map Pin per Card (Optional, Should-have)

**User Story:** As a coordinator, I want a map pin per card, so that I can see where help is needed.

#### Acceptance Criteria

1. WHERE the map pin feature is implemented, THE Card SHALL display a map pin for the Location of the Card.

## Acceptance Checklist

The following end-to-end checks SHALL pass before submission:

1. A messy flood message produces correct Cards in about 2 to 3 seconds.
2. The "Load Sample Flood Alert" button works, including when the AI provider is unavailable (Cards come from Saved_Results).
3. Cards are color-coded, sorted by Urgency, and uncertain fields are marked.
4. The Filters work.
5. A Claim made on one device appears on another device, and a double Claim is blocked.
6. A malformed AI_Provider response or an outage does not crash the CrisisTriage_App.
7. No AI_Provider key appears in the browser or the repository.
8. The CrisisTriage_App works on a phone.
9. The CrisisTriage_App is deployed at a public link.
10. The repository is public, and the demo video is uploaded and checked.
11. The submission is filed before 3:30 pm MYT.

## Judging Criteria (for reference)

Working build 30%, Technical quality 20%, Problem and track fit 20%, Originality 15%, Submission clarity 15%.

## Suggested Build Order (for reference)

1. Backend Extractor and Nebius test call (resolve billing first).
2. Card display and sorting.
3. Filters.
4. Shared storage and Claim button.
5. Saved sample fallback.
6. Deploy.
7. README, team name and terms, demo video and submission (at least 45 minutes).
8. Optional Should-have items only if everything else works.

## Traceability to the Original R1 to R27 Numbering

This table maps the R1 to R27 numbering and the section names in the user's original brief to the requirements in this document.

| Original brief | Requirement |
|---|---|
| R1, R3, R4, R5 | 1 |
| R2 | 2 |
| Extraction fields, R6 | 3, 6 |
| R7 | 4 |
| R8 | 5 |
| R9 | 7 |
| R10, R11, R12, R13, R15 | 8, 9 |
| R14 | 10 |
| R16, R17 | 11 |
| R18, R19, R20, R21, R22, R23 | 12, 13, 14 |
| Reliability, Speed | 16 |
| Usability, Accessibility | 17 |
| Security, Privacy, Cost | 18 |
| R24 to R27 | 19 |
| Submission | 20 |
| Should-have | 15, 21, 22 |
