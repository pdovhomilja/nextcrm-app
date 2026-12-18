import nextConfig from "eslint-config-next/core-web-vitals";

// Folders whose UI text already comes from locales/*.json. Add a folder here once its
// text is moved, so no new English is written into the code there.
const TRANSLATED_FILES = [
  "app/[[]locale]/layout.tsx",
  "app/[[]locale]/(auth)/**/*.tsx",
  "app/[[]locale]/(routes)/layout.tsx",
  "app/[[]locale]/(routes)/components/*.tsx",
  "app/[[]locale]/(routes)/components/menu-items/*.tsx",
  "app/[[]locale]/(routes)/admin/_components/AdminSidebarNav.tsx",
  "components/CommandComponent.tsx",
  "components/campaigns/TipTapEditor.tsx",
  "components/CurrencySwitcher.tsx",
  "components/SetLanguage.tsx",
  "components/ThemeToggle.tsx",
  "components/support.tsx",
  "components/ui/{account-search-combobox,command,dialog,sheet,sidebar,toaster}.tsx",
  "app/[[]locale]/(routes)/**/data-table-{column-header,faceted-filter,pagination,view-options}.tsx",
  "app/[[]locale]/(routes)/admin/users/{table-components,table-data}/*.tsx",
  "app/[[]locale]/(routes)/admin/users/components/partner-account-dialog.tsx",
  "app/[[]locale]/(routes)/admin/{audit-log,crm-settings,currencies}/**/*.tsx",
  "app/[[]locale]/(routes)/admin/invoices/{layout,page}.tsx",
  "app/[[]locale]/(routes)/admin/invoices/{_components,series,tax-rates}/**/*.tsx",
  "app/[[]locale]/(routes)/admin/**/*.tsx",
  "components/crm/audit-log/*.tsx",
  "components/fulltext-search/*.tsx",
  "app/[[]locale]/(routes)/campaigns/page.tsx",
  "app/[[]locale]/(routes)/campaigns/components/*.tsx",
  "app/[[]locale]/(routes)/campaigns/templates/page.tsx",
  "app/[[]locale]/(routes)/campaigns/templates/components/TemplatesView.tsx",
  "app/[[]locale]/(routes)/campaigns/target-lists/page.tsx",
  "app/[[]locale]/(routes)/campaigns/target-lists/{components,table-components}/*.tsx",
  "app/[[]locale]/(routes)/campaigns/targets/page.tsx",
  "app/[[]locale]/(routes)/campaigns/targets/components/TargetsView.tsx",
  "app/[[]locale]/(routes)/campaigns/targets/table-components/*.tsx",
  "app/[[]locale]/(routes)/crm/approvals/**/*.tsx",
  "app/[[]locale]/(routes)/crm/components/{Accounts,Contacts,Contracts,Leads,Opportunities,Products}View.tsx",
  "app/[[]locale]/(routes)/crm/{accounts,contacts,contracts,leads,opportunities,products}/table-components/*.tsx",
  "app/[[]locale]/(routes)/crm/{accounts,contracts,leads,opportunities,products}/table-data/*.tsx",
  "app/[[]locale]/(routes)/crm/products/page.tsx",
  "app/[[]locale]/(routes)/campaigns/target-lists/[[]targetListId]/**/*.tsx",
  "app/[[]locale]/(routes)/campaigns/targets/components/{BulkEnrichTargetsModal,EnrichFieldSelector}.tsx",
  "app/[[]locale]/(routes)/campaigns/targets/enrichment/*.tsx",
  "app/[[]locale]/(routes)/campaigns/targets/[[]targetId]/components/{EnrichButton,TargetContactsTable}.tsx",
  "app/[[]locale]/(routes)/campaigns/**/*.tsx",
  "app/[[]locale]/(routes)/crm/accounts/[[]accountId]/components/TasksView.tsx",
  "app/[[]locale]/(routes)/crm/accounts/[[]accountId]/tasks-data-table/**/*.tsx",
  "app/[[]locale]/(routes)/crm/components/{Documents,Invoices}View.tsx",
  "app/[[]locale]/(routes)/crm/contacts/components/{BulkEnrichModal,EnrichFieldSelector}.tsx",
  "app/[[]locale]/(routes)/crm/contacts/enrichment/*.tsx",
  "app/[[]locale]/(routes)/crm/contacts/[[]contactId]/components/{EnrichButton,EnrichContactDrawer}.tsx",
  "app/[[]locale]/(routes)/crm/tasks/viewtask/[[]taskId]/components/{columns,columns-task,data-table*}.tsx",
  "app/[[]locale]/(routes)/crm/tasks/viewtask/[[]taskId]/data/*.tsx",
  "app/[[]locale]/(routes)/crm/accounts/[[]accountId]/page.tsx",
  "app/[[]locale]/(routes)/crm/accounts/[[]accountId]/components/{AccountDetailActions,AccountOrdersTab,AccountPartnerCard,AccountProductsView,BasicView,CaseStudyCard}.tsx",
  "app/[[]locale]/(routes)/crm/contacts/[[]contactId]/page.tsx",
  "app/[[]locale]/(routes)/crm/leads/[[]leadId]/page.tsx",
  "app/[[]locale]/(routes)/crm/{accounts/[[]accountId],contacts/[[]contactId],leads/[[]leadId]}/components/{ActivitiesSection,HistoryTab}.tsx",
  "app/[[]locale]/(routes)/crm/contacts/[[]contactId]/components/{ContactDetailActions,BasicView}.tsx",
  "app/[[]locale]/(routes)/crm/leads/[[]leadId]/components/{LeadDetailActions,BasicView}.tsx",
  "app/[[]locale]/(routes)/crm/opportunities/[[]opportunityId]/**/*.tsx",
  "app/[[]locale]/(routes)/crm/contracts/[[]contractId]/**/*.tsx",
  "app/[[]locale]/(routes)/crm/products/[[]productId]/**/*.tsx",
  "components/crm/{find-similar-button,similar-records-drawer}.tsx",
  "app/[[]locale]/(routes)/documents/page.tsx",
  "app/[[]locale]/(routes)/documents/components/{batch-actions-bar,columns,data-table*,processing-status-badge}.tsx",
  "app/[[]locale]/(routes)/documents/data/*.tsx",
  "app/[[]locale]/(routes)/emails/**/*.tsx",
  "app/[[]locale]/(routes)/page.tsx",
  "app/[[]locale]/(routes)/components/dasboard/*.tsx",
  "app/[[]locale]/(routes)/crm/dashboard/**/*.tsx",
  "app/[[]locale]/(routes)/profile/**/*.tsx",
  "app/[[]locale]/(routes)/databox/**/*.tsx",
  "app/[[]locale]/(routes)/fulltext-search/**/*.tsx",
  "app/[[]locale]/(routes)/invoices/page.tsx",
  "app/[[]locale]/(routes)/invoices/components/{invoices-table,status-badge}.tsx",
  "app/[[]locale]/(routes)/projects/page.tsx",
  "app/[[]locale]/(routes)/projects/_components/*.tsx",
  "app/[[]locale]/(routes)/projects/{data,table-components}/*.tsx",
  "app/[[]locale]/(routes)/projects/tasks/page.tsx",
  "app/[[]locale]/(routes)/projects/tasks/{components,data}/*.tsx",
  "app/[[]locale]/(routes)/projects/tasks/[[]userId]/*.tsx",
  "app/[[]locale]/(routes)/projects/tasks/viewtask/[[]taskId]/components/{columns,columns-task,data-table*}.tsx",
  "app/[[]locale]/(routes)/projects/tasks/viewtask/[[]taskId]/data/*.tsx",
  "app/[[]locale]/(routes)/crm/components/line-items/*.tsx",
  "app/[[]locale]/(routes)/crm/tasks/**/*.tsx",
  "app/[[]locale]/(routes)/projects/**/*.tsx",
  "app/[[]locale]/(routes)/invoices/**/*.tsx",
  "app/[[]locale]/(routes)/profile/components/{ApiTokens,EmailAccountsList}.tsx",
  "app/[[]locale]/(routes)/profile/components/tabs/EmailAccountsTabContent.tsx",
  "app/[[]locale]/(routes)/reports/**/*.tsx",
  "app/components/NoApiKeyDialog.tsx",
  "components/campaigns/ExportTargetsButton.tsx",
  "components/reports/*.tsx",
  "components/modals/{AddTargetToListModal,CreateTargetListModal,alert-modal}.tsx",
  "app/[[]locale]/(routes)/campaigns/targets/components/{NewTargetForm,UpdateTargetForm}.tsx",
  "app/[[]locale]/(routes)/crm/{accounts,contacts,leads,opportunities}/components/{New,Update}*Form.tsx",
  "app/[[]locale]/(routes)/crm/{contracts,products}/_forms/{create,update}-*.tsx",
  "app/[[]locale]/(routes)/crm/accounts/[[]accountId]/components/{AssignProductForm,NewTaskForm}.tsx",
  "app/[[]locale]/(routes)/crm/components/line-items/{AddLineItemForm,EditLineItemForm}.tsx",
  "components/form/form-datepicker.tsx",
  "components/ui/user-search-combobox.tsx",
  "app/[[]locale]/(routes)/invoices/components/{invoice-form,line-items-editor,totals-panel}.tsx",
  "app/[[]locale]/(routes)/invoices/[[]invoiceId]/components/{add-payment-dialog,send-email-dialog}.tsx",
  "app/[[]locale]/(routes)/projects/{dialogs,forms}/{NewProject,NewTask,UpdateTask,UpdateProject}.tsx",
  "app/[[]locale]/(routes)/projects/boards/[[]boardId]/{dialogs,forms}/{NewSection,NewTaskInProject}.tsx",
  "app/[[]locale]/(routes)/documents/components/{bulk-upload-modal,modal-dropzone}.tsx",
  "app/[[]locale]/(routes)/crm/products/components/ImportProductsDialog.tsx",
  "components/modals/ImportTargetsModal.tsx",
  "components/crm/activities/{ActivityForm,ActivityEntry,ActivitiesView}.tsx",
  "components/modals/upload-file-modal.tsx",
  "components/ui/{minio-uploader,file-uploader-dropzone}.tsx",
  "app/[[]locale]/(routes)/projects/boards/[[]boardId]/dialogs/DeleteProject.tsx",
  "app/[[]locale]/(routes)/documents/components/document-detail-panel.tsx",
];

// Text between tags, text props (placeholder, title, emptyText, ...), toasts, zod messages,
// and text in objects (form messages, menu labels). Words in two or more letters count; names that are the
// same in every language, key names, sample e-mail addresses and URLs do not.
const WORD = "/[A-Za-z]{2}/";
const TEXT_PROPS = 
  "/^(alt|aria-label|description|heading|label|placeholder|title|tooltip)$|(Text|Label|Title|Description|Message|Heading|Placeholder|Tooltip)$/";
const hardcodedText = [
  `JSXElement[openingElement.name.name!=/^(CommandShortcut|kbd)$/] > JSXText[value=${WORD}][value!=/^\\s*(Vercel|shadcnUI|LinkedIn|Instagram|Facebook|X \\(Twitter\\))\\s*$/]`,
  `JSXFragment > JSXText[value=${WORD}]`,
  ...[
    ":matches(JSXElement, JSXFragment) > JSXExpressionContainer",
    `JSXAttribute[name.name=${TEXT_PROPS}]`,
    `JSXAttribute[name.name=${TEXT_PROPS}] > JSXExpressionContainer`,
    "CallExpression[callee.object.name='toast']",
    "CallExpression[callee.name='toast']",
    "CallExpression[callee.object.name='z'][callee.property.name='string']",
    "CallExpression[callee.property.name=/^(email|length|max|min|nonempty|refine|regex|url|uuid)$/]",
    "Property[key.name=/^(description|label|message|placeholder|title)$/]",
  ].flatMap((parent) =>
    ["", " > LogicalExpression", " > ConditionalExpression"].flatMap((wrap) => [
      `${parent}${wrap} > Literal[value=${WORD}][value!=/@|^https?:/]`,
      `${parent}${wrap} > TemplateLiteral > TemplateElement[value.raw=${WORD}]`,
    ]),
  ),
].map((selector) => ({
  selector,
  message: "Move this text to locales/*.json and use next-intl (docs: developers/i18n).",
}));

const config = [
  ...nextConfig,
  { ignores: ["apps/**"] },
  {
    rules: {
      // TanStack Table v9's useReactTable() is known to be incompatible with the
      // React Compiler (it returns functions that can't be safely memoized).
      // The compiler already handles this by skipping memoization for affected
      // components. Downgrading to 'warn' avoids blocking the build while keeping
      // --max-warnings=0 in CI for real errors.
      "react-hooks/incompatible-library": "off",
    },
  },
  // Existing code that eslint-config-next 16.4.2 (react-hooks 7.1.1) newly
  // flags. Each rule is off only for the files where it fires; fix them in a
  // follow-up and drop them from these lists.
  {
    files: [
      "app/[[]locale]/(routes)/profile/components/CalendarConnectionsList.tsx",
      "app/[[]locale]/(routes)/profile/components/ProfilePhotoForm.tsx",
      "app/[[]locale]/(routes)/projects/boards/[[]boardId]/dialogs/DeleteProject.tsx",
      "app/[[]locale]/(routes)/projects/boards/[[]boardId]/dialogs/NewSection.tsx",
      "app/[[]locale]/(routes)/projects/boards/[[]boardId]/forms/NewSection.tsx",
      "app/[[]locale]/(routes)/projects/dialogs/NewProject.tsx",
      "app/[[]locale]/(routes)/projects/dialogs/NewTask.tsx",
      "app/[[]locale]/(routes)/projects/dialogs/UpdateTask.tsx",
      "app/[[]locale]/(routes)/projects/forms/UpdateProject.tsx",
      "components/CommandComponent.tsx",
      "hooks/use-mobile.tsx",
    ],
    rules: { "react-hooks/set-state-in-effect": "off" },
  },
  {
    files: [
      "app/[[]locale]/(routes)/crm/dashboard/_components/CRMKanban.tsx",
      "app/[[]locale]/(routes)/projects/boards/[[]boardId]/components/Kanban.tsx",
      "components/ui/sidebar.tsx",
    ],
    rules: { "react-hooks/refs": "off" },
  },
  {
    files: [
      "app/[[]locale]/(routes)/projects/boards/[[]boardId]/components/Kanban.tsx",
    ],
    rules: { "react-hooks/globals": "off" },
  },
  {
    files: [
      "components/modals/ImportTargetsModal.tsx",
    ],
    rules: { "react-hooks/preserve-manual-memoization": "off" },
  },
  {
    files: TRANSLATED_FILES,
    rules: { "no-restricted-syntax": ["error", ...hardcodedText] },
  },
  {
    files: ["plugins/**/*.{ts,tsx}", "plugins-private/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": ["error", { patterns: [
        { group: ["@/*"], message: "Plugins may import only @nextcrm/plugin-sdk, their own files and npm packages." },
      ] }],
    },
  },
  {
    files: ["app/**/*.{ts,tsx}", "actions/**/*.{ts,tsx}", "lib/**/*.{ts,tsx}", "components/**/*.{ts,tsx}", "inngest/**/*.{ts,tsx}"],
    ignores: ["lib/plugins/plugins.generated.ts"],
    rules: {
      "no-restricted-imports": ["error", { patterns: [
        { group: ["@/plugins/*", "@/plugins-private/*"], message: "Core must not import plugins; use lib/plugins/registry." },
      ] }],
    },
  },
];

export default config;
