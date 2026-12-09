declare namespace ClumsyPlugin {
  type DocumentInfo = {
    key: string;
    name: string;
    kind: "pdf" | "markdown";
    pageCount: number;
    edited: boolean;
    signed: boolean;
    protected: boolean;
    hasForm: boolean;
    hasAttachments: boolean;
    hasScripts: boolean;
    remote?: { source: string; ref: string };
  };

  type CommandContext = { document: DocumentInfo | null };

  type BytesHandle = { id: string; size: number; sha256: string; type?: string };

  type MultipartPart = { name: string; value: string } | { name: string; file: BytesHandle; filename: string };

  type HttpRequest = {
    url: string;
    method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
    headers?: Record<string, string>;
    auth?: boolean;
    download?: boolean;
    body?: string | { json: unknown } | BytesHandle | { multipart: MultipartPart[] };
  };

  type HttpResponse = { status: number; headers: Record<string, string>; text(): string; json(): unknown; content?: BytesHandle };

  type SourceItem = { ref: string; name: string; detail?: string; folder?: boolean };
  type SourceList = { items: SourceItem[]; next?: string; searchable?: boolean };
  type SourceOpened = { name: string; content: BytesHandle; version?: string; canSave?: boolean };
  type SourceSaved = { version: string | null } | { conflict: true };
  type Source = {
    list(request: { folder: string | null; query: string; cursor: string | null }): Promise<SourceList> | SourceList;
    open(request: { ref: string }): Promise<SourceOpened> | SourceOpened;
    save?(request: { ref: string; version: string | null; content: BytesHandle; document: DocumentInfo | null }): Promise<SourceSaved> | SourceSaved;
  };

  type InputField = { type: "text" | "email" | "multiline"; name: string; label?: string; value?: string; placeholder?: string; required?: boolean };
  type SelectField = { type: "select"; name: string; label?: string; value?: string; options: Array<{ value: string; label?: string }> };
  type CheckboxField = { type: "checkbox"; name: string; label?: string; value?: boolean };
  type SimpleField = InputField | SelectField | CheckboxField;
  type RowsField = { type: "rows"; name: string; label?: string; fields: SimpleField[]; min?: number; max?: number; addLabel?: string };
  type FormSpec = { title?: string; text?: string; submit?: string; fields: Array<SimpleField | RowsField> };
  type FormValues = Record<string, string | boolean | Array<Record<string, string | boolean>>>;

  type Bar = { text: string; actions?: Array<{ title: string; command: string }> };

  type Api = {
    commands: { register(id: string, run: (context: CommandContext) => Promise<void> | void): void };
    document: { content(key: string): Promise<BytesHandle>; fingerprint(key: string): Promise<string> };
    wait(ms: number): Promise<void>;
    randomId(): string;
    http: { request(options: HttpRequest): Promise<HttpResponse> };
    auth: { status(): Promise<"signedIn" | "signedOut">; signIn(): Promise<void>; signOut(): Promise<void> };
    ui: {
      message(text: string): Promise<void>;
      confirm(text: string, action: string): Promise<boolean>;
      form(spec: FormSpec): Promise<FormValues | null>;
      progress(label: string): { done(): void };
      bar(key: string, bar: Bar | null): void;
    };
    storage: { get(name: string): Promise<unknown>; set(name: string, value: unknown): Promise<void> };
    openExternal(url: string): Promise<void>;
    sources: { register(id: string, source: Source): void; open(source: string, ref: string): Promise<void> };
    links: { register(handler: (link: { path: string; query: Record<string, string> }) => Promise<void> | void): void };
  };
}

declare const clumsy: ClumsyPlugin.Api;
