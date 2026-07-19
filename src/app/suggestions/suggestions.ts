import { ChangeDetectorRef, Component, NgZone, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { ProfileService, Profile } from '../profile.service';
import { SupabaseService } from '../supabase.service';
import { AuthRoleService } from '../auth-role.service';
import { SuggestionService, FeatureSuggestion, SuggestionMessage, SuggestionStatus } from '../suggestion.service';
import { EmailNotificationsService } from '../email-notifications.service';
import { normalizeEnabledCollections } from '../collection-types';

const MIN_TITLE = 3;
const MIN_BODY = 10;

@Component({
  selector: 'app-suggestions',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './suggestions.html',
  styleUrl: './suggestions.scss'
})
export class SuggestionsComponent implements OnInit {
  public loading = true;
  public saving = false;
  public error = '';
  public success = '';

  public isAdmin = false;
  public auth0Id = '';
  public currentProfile: Profile | null = null;

  public titleInput = '';
  public bodyInput = '';

  public ownSuggestions: FeatureSuggestion[] = [];
  public adminSuggestions: FeatureSuggestion[] = [];
  public readonly adminStatuses: SuggestionStatus[] = ['new', 'reviewing', 'planned', 'done', 'dismissed'];
  public statusDrafts: Record<string, SuggestionStatus> = {};
  public statusNotes: Record<string, string> = {};
  public messageDrafts: Record<string, string> = {};
  public savingStatusIds = new Set<string>();
  public savingMessageIds = new Set<string>();
  public deletingIds = new Set<string>();
  public messagesBySuggestionId: Record<string, SuggestionMessage[]> = {};

  private readonly router = inject(Router);
  private readonly supabase = inject(SupabaseService);
  private readonly profileService = inject(ProfileService);
  private readonly authRoles = inject(AuthRoleService);
  private readonly suggestionService = inject(SuggestionService);
  private readonly emailNotifications = inject(EmailNotificationsService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly zone = inject(NgZone);

  public async ngOnInit() {
    try {
      const auth0Id = await this.supabase.getCurrentUserId();
      if (!auth0Id) {
        this.syncView(() => { this.error = 'You need to sign in again.'; });
        return;
      }

      const [profile, isAdmin] = await Promise.all([
        this.profileService.loadByAuth0Id(auth0Id),
        this.authRoles.isAdmin()
      ]);

      if (!profile) {
        void this.router.navigate(['/profile-setup']);
        return;
      }

      this.syncView(() => {
        this.auth0Id = auth0Id;
        this.currentProfile = profile;
        this.isAdmin = isAdmin;
      });

      await this.refresh();
    } catch (err) {
      console.error('Failed to load suggestions page', err);
      this.syncView(() => { this.error = 'Failed to load suggestions.'; });
    } finally {
      this.syncView(() => { this.loading = false; });
    }
  }

  public get canSubmit() {
    return this.titleInput.trim().length >= MIN_TITLE && this.bodyInput.trim().length >= MIN_BODY;
  }

  public get titleLen() { return this.titleInput.trim().length; }
  public get bodyLen() { return this.bodyInput.trim().length; }
  public get adminNewCount() {
    return this.adminSuggestions.filter(s => s.status === 'new').length;
  }

  public async submit() {
    const title = this.titleInput.trim();
    const body = this.bodyInput.trim();

    if (!this.auth0Id || title.length < MIN_TITLE || body.length < MIN_BODY) return;

    this.syncView(() => { this.saving = true; this.error = ''; this.success = ''; });

    try {
      const suggestion = await this.suggestionService.create(
        this.auth0Id, this.currentProfile?.id ?? null, title, body
      );
      void this.emailNotifications.notifySuggestionSubmitted(suggestion.id, this.pageUrl());
      this.syncView(() => { this.titleInput = ''; this.bodyInput = ''; this.success = 'Suggestion sent!'; });
      await this.refresh();
    } catch (err) {
      console.error('Failed to submit suggestion', err);
      this.syncView(() => { this.error = err instanceof Error ? err.message : 'Failed to submit.'; });
    } finally {
      this.syncView(() => { this.saving = false; });
    }
  }

  public get hasOpenAdminWork() {
    return this.adminSuggestions.some(s => s.status !== 'done' && s.status !== 'dismissed');
  }

  public statusLabel(status: SuggestionStatus): string {
    const labels: Record<SuggestionStatus, string> = {
      new: 'New',
      reviewing: 'Reviewing',
      planned: 'Planned',
      done: 'Done',
      dismissed: 'Dismissed',
    };
    return labels[status];
  }

  public statusDescription(status: SuggestionStatus): string {
    const descriptions: Record<SuggestionStatus, string> = {
      new: 'Waiting for an admin to look at it.',
      reviewing: 'Being clarified or assessed.',
      planned: 'Accepted and queued for work.',
      done: 'Completed.',
      dismissed: 'Not being taken forward.',
    };
    return descriptions[status];
  }

  public suggestionMessages(suggestionId: string): SuggestionMessage[] {
    return this.messagesBySuggestionId[suggestionId] ?? [];
  }

  public authorName(message: SuggestionMessage): string {
    return message.author?.username ?? (message.author_auth0_id === this.auth0Id ? 'You' : 'Admin');
  }

  public canSaveStatus(suggestion: FeatureSuggestion): boolean {
    return this.isAdmin
      && !this.savingStatusIds.has(suggestion.id)
      && (
        this.statusDrafts[suggestion.id] !== suggestion.status
        || !!this.statusNotes[suggestion.id]?.trim()
      );
  }

  public canSendMessage(suggestion: FeatureSuggestion): boolean {
    return !!this.auth0Id
      && !this.savingMessageIds.has(suggestion.id)
      && !!this.messageDrafts[suggestion.id]?.trim();
  }

  public async saveStatusUpdate(suggestion: FeatureSuggestion) {
    if (!this.isAdmin) return;
    const nextStatus = this.statusDrafts[suggestion.id] ?? suggestion.status;
    const note = this.statusNotes[suggestion.id]?.trim() ?? '';
    if (nextStatus === suggestion.status && !note) return;

    this.savingStatusIds = new Set(this.savingStatusIds).add(suggestion.id);
    this.syncView(() => { this.error = ''; this.success = ''; });
    try {
      if (nextStatus !== suggestion.status) {
        await this.suggestionService.updateStatus(suggestion.id, nextStatus);
        void this.emailNotifications.notifySuggestionStatusChanged(suggestion.id, this.pageUrl());
      }
      if (note) {
        const prefix = nextStatus !== suggestion.status
          ? `Status changed to ${this.statusLabel(nextStatus)}. `
          : '';
        await this.suggestionService.addMessage(
          suggestion.id,
          this.auth0Id,
          this.currentProfile?.id ?? null,
          `${prefix}${note}`
        );
      }
      this.syncView(() => {
        this.statusNotes[suggestion.id] = '';
        this.success = 'Suggestion updated.';
      });
      await this.refresh();
    } catch (err) {
      console.error('Failed to update status', err);
      this.syncView(() => { this.error = err instanceof Error ? err.message : 'Failed to update suggestion status.'; });
    } finally {
      this.syncView(() => {
        this.savingStatusIds = this.removeSavingId(this.savingStatusIds, suggestion.id);
      });
    }
  }

  public async sendMessage(suggestion: FeatureSuggestion) {
    const body = this.messageDrafts[suggestion.id]?.trim() ?? '';
    if (!this.auth0Id || !body) return;

    this.savingMessageIds = new Set(this.savingMessageIds).add(suggestion.id);
    this.syncView(() => { this.error = ''; this.success = ''; });
    try {
      await this.suggestionService.addMessage(
        suggestion.id,
        this.auth0Id,
        this.currentProfile?.id ?? null,
        body
      );
      this.syncView(() => {
        this.messageDrafts[suggestion.id] = '';
        this.success = 'Message sent.';
      });
      await this.refresh();
    } catch (err) {
      console.error('Failed to send suggestion message', err);
      this.syncView(() => { this.error = err instanceof Error ? err.message : 'Failed to send message.'; });
    } finally {
      this.syncView(() => {
        this.savingMessageIds = this.removeSavingId(this.savingMessageIds, suggestion.id);
      });
    }
  }

  public async deleteSuggestion(suggestion: FeatureSuggestion) {
    if (!confirm(`Delete "${suggestion.title}"? This cannot be undone.`)) return;

    this.deletingIds = new Set(this.deletingIds).add(suggestion.id);
    this.syncView(() => { this.error = ''; this.success = ''; });
    try {
      await this.suggestionService.delete(suggestion.id);
      this.syncView(() => { this.success = 'Suggestion deleted.'; });
      await this.refresh();
    } catch (err) {
      console.error('Failed to delete suggestion', err);
      this.syncView(() => { this.error = err instanceof Error ? err.message : 'Failed to delete suggestion.'; });
    } finally {
      this.syncView(() => {
        this.deletingIds = this.removeSavingId(this.deletingIds, suggestion.id);
      });
    }
  }

  public goBack() {
    const path = normalizeEnabledCollections(this.currentProfile?.enabled_collections)[0];
    void this.router.navigate(['/', path]);
  }

  public trackById(_: number, item: { id: string }) { return item.id; }

  private async refresh() {
    if (!this.auth0Id) return;

    const ownResult = await this.suggestionService.listOwn(this.auth0Id).catch(() => [] as FeatureSuggestion[]);

    let adminResult: FeatureSuggestion[] = [];
    if (this.isAdmin) {
      try {
        adminResult = await this.suggestionService.listAdminInbox();
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        this.syncView(() => { this.error = `Admin inbox error: ${msg}`; });
      }
    }

    const suggestionIds = [...new Set([...ownResult, ...adminResult].map(s => s.id))];
    let messages: Record<string, SuggestionMessage[]> = {};
    try {
      messages = await this.suggestionService.listMessages(suggestionIds);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.syncView(() => { this.error = msg; });
    }

    this.syncView(() => {
      this.ownSuggestions = ownResult;
      this.adminSuggestions = adminResult;
      this.messagesBySuggestionId = messages;
      this.statusDrafts = adminResult.reduce<Record<string, SuggestionStatus>>((acc, suggestion) => {
        acc[suggestion.id] = this.statusDrafts[suggestion.id] ?? suggestion.status;
        return acc;
      }, {});
    });
  }

  private pageUrl(): string {
    return new URL('suggestions', document.baseURI).toString();
  }

  private syncView(update: () => void) {
    this.zone.run(() => { update(); this.cdr.detectChanges(); });
  }

  private removeSavingId(ids: Set<string>, id: string): Set<string> {
    const next = new Set(ids);
    next.delete(id);
    return next;
  }
}
