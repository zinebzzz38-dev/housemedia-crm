// Maps database errors to message keys in the "Errors" namespace. Messages raised by our own guards are
// matched by text; anything else falls back to a generic key. Raw database errors are never shown.

type DbError = { code?: string; message?: string } | null | undefined;

const BY_MESSAGE: [RegExp, string][] = [
  [/last active administrator/i, "lastAdmin"],
  [/cannot be returned to pending/i, "noReturnToPending"],
  [/one_open_per_email/i, "invitationExists"],
  [/assign a lead to someone else|change the lead owner/i, "ownerChangeNotAllowed"],
  [/credit a lead to someone else/i, "sourceNotAllowed"],
  [/owner must be an active/i, "ownerInactive"],
  [/archive or restore/i, "archiveNotAllowed"],
  [/Only administrators can confirm a contract/i, "contractAdminOnly"],
  [/Only a won lead/i, "contractNeedsWon"],
  [/confirmed contract/i, "contractLocked"],
  [/reopen a won or lost lead/i, "reopenNotAllowed"],
  [/Lead not found/i, "leadNotFound"],
  [/assignee does not have access/i, "assigneeNoAccess"],
  [/only change the status of a follow-up/i, "followUpStatusOnly"],
  [/Only the assignee or a manager/i, "followUpNotAllowed"],
  [/already responsible for this lead/i, "collaboratorIsOwner"],
  [/Collaborators must be active/i, "collaboratorInactive"],
  [/lead_collaborators_pkey/i, "collaboratorExists"],
  [/already closed/i, "invitationClosed"],
  [/Only a won lead with a confirmed contract can become a client/i, "clientNotEligible"],
  [/takes its details from the lead/i, "clientDetailsFromLead"],
  [/clients_source_lead_id_key/i, "clientExists"],
  [/archived client cannot be edited/i, "clientArchivedReadOnly"],
  [/Only administrators can create clients/i, "notAllowed"],
  [/Use the task actions/i, "taskActionsOnly"],
  [/Only administrators can edit or reassign tasks/i, "taskEditManagersOnly"],
  [/Tasks can only be assigned to active/i, "assigneeInactive"],
  [/Tasks cannot be added to a closed project/i, "projectClosed"],
  [/open task\(s\); deliver or cancel/i, "projectOpenTasks"],
  [/open project\(s\) and .* open task\(s\); close them/i, "clientOpenWork"],
  [/client is archived; restore it before adding projects/i, "clientArchivedNoProjects"],
  [/This status change is not allowed/i, "statusChangeNotAllowed"],
  [/Task not found/i, "taskNotFound"],
  [/Only the task owner or an administrator/i, "taskOwnerOnly"],
  [/Links cannot be edited/i, "linkEditNotAllowed"],
  [/link was already removed/i, "linkAlreadyRemoved"],
  [/Only administrators can (review tasks|record the client)/i, "reviewAdminOnly"],
  [/Describe the changes|Record who decided/i, "feedbackNoteRequired"],
  [/Only an approved task can be delivered/i, "deliverNeedsApproval"],
  [/valid final link/i, "finalLinkInvalid"],
  [/same as the current one/i, "finalLinkSame"],
  [/reason for correcting the final link/i, "finalLinkReasonRequired"],
  [/only be corrected on a delivered task/i, "finalLinkOnlyDelivered"],
  [/reopen tasks|can be reopened|say whether the request/i, "reopenNotAllowedTask"],
  [/cancel tasks|reason for cancelling/i, "cancelNotAllowed"],
  [/marked blocked or unblocked/i, "blockerNotAllowed"],
  [/what the task is waiting for/i, "blockerReasonRequired"],
];

export function dbErrorKey(error: DbError): string {
  if (!error) return "generic";
  const message = error.message ?? "";
  for (const [pattern, key] of BY_MESSAGE) if (pattern.test(message)) return key;
  if (error.code === "42501") return "notAllowed";
  if (error.code === "23505") return "duplicate";
  if (error.code === "23514" || error.code === "22001" || error.code === "22P02" || error.code === "23502") {
    return "invalidInput";
  }
  return "generic";
}
