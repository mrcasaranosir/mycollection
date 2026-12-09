import { Injectable } from '@angular/core';
import { SupabaseService } from './supabase.service';

type NotificationEmailPayload =
  | {
      type: 'suggestion_submitted';
      suggestionId: string;
      actionUrl: string;
    }
  | {
      type: 'suggestion_status_changed';
      suggestionId: string;
      actionUrl: string;
    };

@Injectable({ providedIn: 'root' })
export class EmailNotificationsService {
  constructor(private supabase: SupabaseService) {}

  public async notifySuggestionSubmitted(suggestionId: string, actionUrl: string): Promise<void> {
    await this.invoke({
      type: 'suggestion_submitted',
      suggestionId,
      actionUrl
    });
  }

  public async notifySuggestionStatusChanged(suggestionId: string, actionUrl: string): Promise<void> {
    await this.invoke({
      type: 'suggestion_status_changed',
      suggestionId,
      actionUrl
    });
  }

  private async invoke(body: NotificationEmailPayload): Promise<void> {
    const client = await this.supabase.getClient();
    if (!client) {
      return;
    }

    const { error } = await client.functions.invoke('notification-email', { body });

    if (error) {
      console.warn('Failed to send notification email', error);
    }
  }
}
