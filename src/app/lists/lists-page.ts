import { Component, HostListener, ViewEncapsulation, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { SupabaseService } from '../supabase.service';
import { PlanMenu, PlanMenuHostComponent } from '../planning/plan-shared';

interface LbList {
  id: number;
  title: string;
  tag: string;
  url: string | null;
}

const TABLE = 'letterboxd_lists';
/** The order tags are shown in; any new tag goes after these, and Untagged last. */
const TAG_ORDER = ['Owned', 'Directors ranked', 'Performers ranked', 'Film series ranked', 'Watchlist', 'Horrorfest', 'Misc', 'Year'];
const UNTAGGED = 'Untagged';

@Component({
  selector: 'lb-lists-page',
  standalone: true,
  encapsulation: ViewEncapsulation.None,
  imports: [FormsModule, PlanMenuHostComponent],
  styleUrls: ['../planning/planning.scss', './lists.scss'],
  template: `
    <div class="pl lb">
      <nav class="pl-topnav" aria-label="Site">
        <button type="button" class="pl-navchip" (click)="go('/bluray')"><i class="pi pi-video"></i><span>Blu-rays</span></button>
        <button type="button" class="pl-navchip" (click)="go('/diary')"><i class="pi pi-book"></i><span>Film Diary</span></button>
        <button type="button" class="pl-navchip" (click)="go('/planning')"><i class="pi pi-calendar"></i><span>Planning</span></button>
        <span class="pl-navchip is-active"><i class="pi pi-list"></i><span>Lists</span></span>
        @if (saving()) { <span class="pl-saving"><i class="pi pi-spin pi-spinner"></i>Saving…</span> }
      </nav>

      <header class="pl-head">
        <div class="pl-head__title">
          <h1>Letterboxd Lists</h1>
          <span class="pl-spacer"></span>
          <button type="button" class="pl-btn pl-btn--primary" (click)="openNew()"><i class="pi pi-plus"></i><span>Add list</span></button>
        </div>
        @if (loaded()) {
          <p class="pl-head__summary">
            <span><strong>{{ lists().length }}</strong> lists</span>
            <span><strong>{{ realTagCount() }}</strong> tags</span>
            @if (untaggedCount()) { <span class="lb-warn-text"><strong>{{ untaggedCount() }}</strong> need a tag</span> }
          </p>
        }
      </header>

      <div class="lb-sticky">
        <label class="pl-search lb-search">
          <i class="pi pi-search"></i>
          <input type="search" [ngModel]="query()" (ngModelChange)="query.set($event)" placeholder="Do I have a list for…" aria-label="Search your lists" autocomplete="off" />
        </label>
        <div class="lb-chips" role="group" aria-label="Filter by tag">
          @for (t of chips(); track t.tag) {
            <button type="button" class="lb-chip" [class.is-on]="tag() === t.tag" [class.is-warn]="t.tag === untagged"
                    [attr.aria-pressed]="tag() === t.tag" (click)="tag.set(t.tag)">
              {{ t.tag }} <b>{{ t.count }}</b>
            </button>
          }
        </div>
      </div>

      <main class="pl-main">
        @if (error()) {
          <div class="pl-error-note">
            <p>{{ error() }}</p>
            <button type="button" class="pl-btn" (click)="load()"><i class="pi pi-refresh"></i>Try again</button>
          </div>
        } @else if (!loaded()) {
          <div class="pl-loading"><i class="pi pi-spin pi-spinner"></i>Loading your lists…</div>
        } @else if (!groups().length) {
          <div class="pl-empty-note">
            <i class="pi pi-search"></i>
            @if (query().trim()) {
              <p>No list matching <strong>“{{ query().trim() }}”</strong>. You don’t have one yet.</p>
              <button type="button" class="pl-btn pl-btn--primary" (click)="openNew(query().trim())"><i class="pi pi-plus"></i>Add “{{ query().trim() }}”</button>
            } @else {
              <p>No lists here yet.</p>
              <button type="button" class="pl-btn pl-btn--primary" (click)="openNew()"><i class="pi pi-plus"></i>Add a list</button>
            }
          </div>
        } @else {
          @for (g of groups(); track g.tag) {
            <section class="lb-group" [attr.aria-label]="g.tag">
              <h2 class="lb-group__head">{{ g.tag }} <span>{{ g.items.length }}</span></h2>
              <ul class="lb-items" [class.is-warn]="g.tag === untagged">
                @for (l of g.items; track l.id) {
                  <li class="lb-item">
                    @if (safeUrl(l.url); as href) {
                      <a class="lb-item__link" [href]="href" [attr.target]="standalone ? null : '_blank'" rel="noopener">
                        <span class="lb-item__title">
                          @for (part of highlight(l.title); track $index) {
                            @if (part.hit) { <mark>{{ part.text }}</mark> } @else { {{ part.text }} }
                          }
                        </span>
                        <i class="pi pi-external-link"></i>
                      </a>
                    } @else {
                      <span class="lb-item__link is-plain">
                        <span class="lb-item__title">{{ l.title }}</span>
                        <span class="pl-meta pl-meta--muted">No link</span>
                      </span>
                    }
                    <button type="button" class="pl-icon-btn" (click)="itemMenu($event, l)" [attr.aria-label]="'Options for ' + l.title"><i class="pi pi-ellipsis-h"></i></button>
                  </li>
                }
              </ul>
            </section>
          }
        }
      </main>

      <p class="pl-attrib">Your lists live on Letterboxd — this page keeps track of them by title and tag, and links straight to each one.</p>

      <div class="pl-toasts" aria-live="polite">
        @if (toast(); as t) {
          <div class="pl-toast" [class.is-error]="t.error">
            <span>{{ t.message }}</span>
            @if (t.undo) { <button type="button" class="pl-link-btn" (click)="undoDelete()">Undo</button> }
            <button type="button" class="pl-icon-btn" (click)="toast.set(null)" aria-label="Dismiss"><i class="pi pi-times"></i></button>
          </div>
        }
      </div>

      <pl-menu-host />

      @if (editing(); as ed) {
        <div class="pl-modal-backdrop" (click)="editing.set(null)"></div>
        <div class="pl-modal pl-modal--narrow" role="dialog" aria-modal="true" aria-labelledby="lb-edit-title">
          <header class="pl-modal__head">
            <h2 id="lb-edit-title">{{ ed.id ? 'Edit list' : 'Add a list' }}</h2>
            <button type="button" class="pl-icon-btn" (click)="editing.set(null)" aria-label="Close"><i class="pi pi-times"></i></button>
          </header>
          <div class="pl-modal__body">
            <label class="pl-field"><span>Title</span>
              <input class="pl-input" [ngModel]="formTitle()" (ngModelChange)="formTitle.set($event)" placeholder="e.g. Greta Gerwig Ranked" autofocus />
            </label>
            @if (duplicate(); as d) {
              <p class="lb-dupe"><i class="pi pi-info-circle"></i>You already have “{{ d.title }}” in {{ d.tag }}.</p>
            }
            <label class="pl-field"><span>Tag</span>
              <select class="pl-select" [ngModel]="formTag()" (ngModelChange)="formTag.set($event)">
                @for (t of tagOptions(); track t) { <option [ngValue]="t">{{ t }}</option> }
                <option [ngValue]="'__new'">+ New tag…</option>
              </select>
            </label>
            @if (formTag() === '__new') {
              <label class="pl-field"><span>New tag name</span>
                <input class="pl-input" [ngModel]="formNewTag()" (ngModelChange)="formNewTag.set($event)" placeholder="e.g. Studios ranked" />
              </label>
            }
            <label class="pl-field"><span>Letterboxd link <em>(optional)</em></span>
              <input class="pl-input" type="url" [ngModel]="formUrl()" (ngModelChange)="formUrl.set($event)" placeholder="https://boxd.it/…" />
            </label>
            @if (formUrl().trim() && !safeUrl(formUrl().trim())) {
              <p class="pl-muted pl-small">The link needs to start with https:// — it won’t be saved otherwise.</p>
            }
          </div>
          <footer class="pl-modal__foot">
            <button type="button" class="pl-btn pl-btn--ghost" (click)="editing.set(null)">Cancel</button>
            <button type="button" class="pl-btn pl-btn--primary" (click)="save()" [disabled]="!canSave() || saving()">{{ ed.id ? 'Save' : 'Add list' }}</button>
          </footer>
        </div>
      }
    </div>
  `,
})
export class ListsPageComponent {
  private readonly supabase = inject(SupabaseService);
  private readonly router = inject(Router);
  private readonly menu = inject(PlanMenu);
  public readonly untagged = UNTAGGED;
  /** Home-screen app on iPhone: links that open a new tab can do nothing there, so open them in place (iOS shows its own browser with a Done button). */
  public readonly standalone = (navigator as unknown as { standalone?: boolean }).standalone === true
    || window.matchMedia('(display-mode: standalone)').matches;

  public readonly lists = signal<LbList[]>([]);
  public readonly loaded = signal(false);
  public readonly error = signal('');
  public readonly saving = signal(false);
  public readonly query = signal('');
  public readonly tag = signal('All');
  public readonly toast = signal<{ message: string; undo?: boolean; error?: boolean } | null>(null);

  public readonly editing = signal<{ id: number | null } | null>(null);
  public readonly formTitle = signal('');
  public readonly formTag = signal('');
  public readonly formNewTag = signal('');
  public readonly formUrl = signal('');

  private lastDeleted: LbList | null = null;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    void this.load();
  }

  /** Tags in the preferred order, then any others alphabetically, with Untagged last. */
  public readonly allTags = computed(() => {
    const present = new Set(this.lists().map(l => l.tag || UNTAGGED));
    const known = TAG_ORDER.filter(t => present.has(t));
    const extra = [...present].filter(t => !TAG_ORDER.includes(t) && t !== UNTAGGED).sort((a, b) => a.localeCompare(b));
    return [...known, ...extra, ...(present.has(UNTAGGED) ? [UNTAGGED] : [])];
  });

  public readonly tagOptions = computed(() => {
    const tags = new Set([...TAG_ORDER, ...this.allTags()]);
    tags.delete(UNTAGGED);
    return [...tags];
  });

  public readonly realTagCount = computed(() => this.allTags().filter(t => t !== UNTAGGED).length);
  public readonly untaggedCount = computed(() => this.lists().filter(l => (l.tag || UNTAGGED) === UNTAGGED).length);

  public readonly chips = computed(() => {
    const lists = this.lists();
    return [
      { tag: 'All', count: lists.length },
      ...this.allTags().map(t => ({ tag: t, count: lists.filter(l => (l.tag || UNTAGGED) === t).length })),
    ];
  });

  public readonly groups = computed(() => {
    const q = this.query().trim().toLowerCase();
    const tag = this.tag();
    const matches = this.lists().filter(l => (!q || l.title.toLowerCase().includes(q)) && (tag === 'All' || (l.tag || UNTAGGED) === tag));
    // While searching, show matches from every tag so nothing is missed.
    const order = q || tag === 'All' ? this.allTags() : [tag];
    return order
      .map(t => ({ tag: t, items: matches.filter(l => (l.tag || UNTAGGED) === t).sort((a, b) => a.title.localeCompare(b.title)) }))
      .filter(g => g.items.length);
  });

  public readonly duplicate = computed(() => {
    const t = this.formTitle().trim().toLowerCase();
    if (!t) return null;
    const id = this.editing()?.id ?? null;
    return this.lists().find(l => l.id !== id && l.title.trim().toLowerCase() === t) ?? null;
  });

  public readonly canSave = computed(() => !!this.formTitle().trim() && (this.formTag() !== '__new' || !!this.formNewTag().trim()));

  public go(path: string) { void this.router.navigate([path]); }

  public safeUrl(url: string | null): string | null {
    return url && /^https?:\/\//i.test(url.trim()) ? url.trim() : null;
  }

  public highlight(title: string): { text: string; hit: boolean }[] {
    const q = this.query().trim();
    if (!q) return [{ text: title, hit: false }];
    const i = title.toLowerCase().indexOf(q.toLowerCase());
    if (i < 0) return [{ text: title, hit: false }];
    return [
      { text: title.slice(0, i), hit: false },
      { text: title.slice(i, i + q.length), hit: true },
      { text: title.slice(i + q.length), hit: false },
    ].filter(p => p.text);
  }

  public async load() {
    this.error.set('');
    const client = await this.supabase.getClient();
    if (!client) { this.error.set('Could not connect to the database.'); return; }
    const { data, error } = await client.from(TABLE).select('id, title, tag, url').order('title');
    if (error) { this.error.set('Your lists could not be loaded. Check your connection and try again.'); return; }
    this.lists.set(((data ?? []) as LbList[]).map(l => ({ ...l, id: Number(l.id) })));
    this.loaded.set(true);
  }

  public openNew(title = '') {
    this.formTitle.set(title);
    this.formTag.set(this.tag() !== 'All' && this.tag() !== UNTAGGED ? this.tag() : this.tagOptions()[0] ?? '__new');
    this.formNewTag.set('');
    this.formUrl.set('');
    this.editing.set({ id: null });
  }

  public openEdit(l: LbList) {
    this.formTitle.set(l.title);
    this.formTag.set(l.tag && l.tag !== UNTAGGED ? l.tag : this.tagOptions()[0] ?? '__new');
    this.formNewTag.set('');
    this.formUrl.set(l.url ?? '');
    this.editing.set({ id: l.id });
  }

  public itemMenu(event: Event, l: LbList) {
    const items = [
      { label: 'Edit', icon: 'pi-pencil', run: () => this.openEdit(l) },
      { label: 'Delete', icon: 'pi-trash', danger: true, separatorBefore: true, run: () => void this.remove(l) },
    ];
    const href = this.safeUrl(l.url);
    if (href) items.unshift({ label: 'Open on Letterboxd', icon: 'pi-external-link', run: () => { if (this.standalone) window.location.href = href; else window.open(href, '_blank', 'noopener'); } });
    this.menu.open(event, items);
  }

  public async save() {
    const ed = this.editing();
    if (!ed || !this.canSave()) return;
    const row = {
      title: this.formTitle().trim(),
      tag: this.formTag() === '__new' ? this.formNewTag().trim() : this.formTag(),
      url: this.safeUrl(this.formUrl()),
      updated_at: new Date().toISOString(),
    };
    this.saving.set(true);
    const client = await this.supabase.getClient();
    const res = client
      ? ed.id
        ? await client.from(TABLE).update(row).eq('id', ed.id).select('id, title, tag, url').single()
        : await client.from(TABLE).insert(row).select('id, title, tag, url').single()
      : null;
    this.saving.set(false);
    if (!res || res.error || !res.data) { this.showToast('That list could not be saved.', false, true); return; }
    const saved = { ...(res.data as LbList), id: Number((res.data as LbList).id) };
    this.lists.update(list => (ed.id ? list.map(l => (l.id === ed.id ? saved : l)) : [...list, saved]));
    this.editing.set(null);
    this.showToast(ed.id ? `Saved “${saved.title}”` : `Added “${saved.title}” to ${saved.tag}`);
  }

  public async remove(l: LbList) {
    this.lists.update(list => list.filter(x => x.id !== l.id));
    const client = await this.supabase.getClient();
    const res = client ? await client.from(TABLE).delete().eq('id', l.id) : null;
    if (!res || res.error) {
      this.lists.update(list => [...list, l]);
      this.showToast('That list could not be deleted.', false, true);
      return;
    }
    this.lastDeleted = l;
    this.showToast(`Deleted “${l.title}” (it’s still on Letterboxd)`, true);
  }

  public async undoDelete() {
    const l = this.lastDeleted;
    this.toast.set(null);
    if (!l) return;
    this.lastDeleted = null;
    const client = await this.supabase.getClient();
    const res = client ? await client.from(TABLE).insert({ id: l.id, title: l.title, tag: l.tag, url: l.url }).select('id, title, tag, url').single() : null;
    if (!res || res.error) { this.showToast('Could not undo that.', false, true); return; }
    this.lists.update(list => [...list, l]);
  }

  private showToast(message: string, undo = false, error = false) {
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toast.set({ message, undo, error });
    this.toastTimer = setTimeout(() => this.toast.set(null), undo ? 8000 : 4000);
  }

  @HostListener('document:keydown.escape')
  public onEscape() {
    if (this.editing()) this.editing.set(null);
  }
}
