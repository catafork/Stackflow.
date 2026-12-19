import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { ChatWindow } from '../components/messages/ChatWindow';
import { ConversationList } from '../components/messages/ConversationList';
import {
  buildConversationId,
  buildMedicineUpdateTemplate,
  evaluateMessagingPermission,
  formatPresenceStatus,
  generateMessageId,
  groupMessagesByDay,
  MAX_MESSAGE_LENGTH,
  validateMessagePayload,
} from '../utils/messageValidation';
import {
  buildPrivacySafePushContent,
  isNotificationEnabledForEvent,
} from '../utils/notificationTypes';

describe('Category 9 — Family Messaging Validation & Permissions', () => {
  it('builds canonical deterministic conversation IDs and unique message IDs', () => {
    expect(buildConversationId('user_b', 'user_a')).toBe('user_a__user_b');
    expect(buildConversationId('user_a', 'user_b')).toBe('user_a__user_b');
    expect(() => buildConversationId('user_a', 'user_a')).toThrow();

    const id1 = generateMessageId();
    const id2 = generateMessageId();
    expect(id1).toMatch(/^MSG-/);
    expect(id1).not.toBe(id2);
  });

  it('validates message length, strips sensitive prescription fields, and supports medicine update templates', () => {
    expect(validateMessagePayload({ text: '   ' }).valid).toBe(false);
    expect(validateMessagePayload({ text: 'x'.repeat(MAX_MESSAGE_LENGTH + 1) }).valid).toBe(false);

    const res = validateMessagePayload({
      text: 'Time for evening Metformin',
      messageType: 'medicine_reminder',
      medicineContext: {
        medicineName: 'Metformin (500 mg)',
        scheduledTime: '8:00 PM',
        prescriptionId: 'RX-SECRET-999',
        prescribingDoctor: 'Dr. Private',
      },
    });

    expect(res.valid).toBe(true);
    expect(res.value.messageType).toBe('medicine_reminder');
    expect(res.value.medicineContext).toEqual({
      medicineName: 'Metformin (500 mg)',
      scheduledTime: '8:00 PM',
      dosageNote: '',
    });
    expect(res.value.medicineContext.prescriptionId).toBeUndefined();

    const tpl = buildMedicineUpdateTemplate({
      messageType: 'missed_reminder',
      medicineName: 'Amlodipine',
      scheduledTime: '9:00 AM',
    });
    expect(tpl).toContain('Amlodipine');
    expect(tpl).toContain('9:00 AM');
  });

  it('enforces accepted connection + sendMessages permission and never trusts profile tags', () => {
    // Unconnected
    expect(evaluateMessagingPermission([], 'u1', 'u2')).toMatchObject({
      allowed: false,
      reason: 'not_connected',
    });

    // Pending connection even if tagged pharmacist
    expect(
      evaluateMessagingPermission(
        [
          {
            ownerId: 'u1',
            granteeId: 'u2',
            granteeTag: 'pharmacist',
            accessStatus: 'pending',
            permissions: { sendMessages: false },
          },
        ],
        'u1',
        'u2'
      )
    ).toMatchObject({ allowed: false, reason: 'connection_pending' });

    // Active connection with sendMessages disabled
    expect(
      evaluateMessagingPermission(
        [
          {
            ownerId: 'u1',
            granteeId: 'u2',
            granteeTag: 'family_member',
            accessStatus: 'active',
            permissions: { viewBasicInfo: true, sendMessages: false },
          },
        ],
        'u1',
        'u2'
      )
    ).toMatchObject({ allowed: false, reason: 'messaging_permission_disabled' });

    // Active connection with sendMessages explicitly enabled
    expect(
      evaluateMessagingPermission(
        [
          {
            ownerId: 'u1',
            granteeId: 'u2',
            accessStatus: 'active',
            permissions: { viewBasicInfo: true, sendMessages: true },
          },
        ],
        'u1',
        'u2'
      )
    ).toMatchObject({ allowed: true, reason: 'authorized' });

    // Revoked connection blocks messaging immediately
    expect(
      evaluateMessagingPermission(
        [
          {
            ownerId: 'u1',
            granteeId: 'u2',
            accessStatus: 'revoked',
            permissions: { sendMessages: false },
          },
        ],
        'u1',
        'u2'
      )
    ).toMatchObject({ allowed: false, reason: 'connection_revoked' });
  });

  it('formats presence honestly, groups messages by day, and integrates with Category 8 message notifications', () => {
    const now = new Date('2026-12-19T12:00:00Z').getTime();
    expect(formatPresenceStatus({ online: true, lastSeenAt: new Date(now - 60000) }, now)).toEqual({
      isOnline: true,
      label: 'Online',
    });
    expect(formatPresenceStatus({ online: true, lastSeenAt: new Date(now - 10 * 60000) }, now)).toEqual({
      isOnline: false,
      label: 'Active 10m ago',
    });

    const grouped = groupMessagesByDay(
      [
        { id: 'm1', createdAt: new Date(now - 86400000), text: 'Yesterday' },
        { id: 'm2', createdAt: new Date(now), text: 'Today' },
      ],
      now
    );
    expect(grouped.map((g) => g.label)).toEqual(['Yesterday', 'Today']);

    expect(
      isNotificationEnabledForEvent('new_message', 'message', { messageNotifications: true })
    ).toBe(true);
    expect(
      isNotificationEnabledForEvent('new_message', 'message', { messageNotifications: false })
    ).toBe(false);

    const safePush = buildPrivacySafePushContent({
      title: 'New Message from Sara',
      message: 'Private note about Metformin',
      category: 'message',
      eventType: 'new_message',
      hideSensitivePushPreviews: true,
    });
    expect(safePush.body).not.toContain('Metformin');
  });
});

describe('Category 9 — ConversationList & ChatWindow UI', () => {
  const sampleContact = {
    peerUid: 'u2',
    name: 'Sara Khan',
    photo: '',
    profileTag: 'family_member',
    relationship: 'Daughter',
    canMessage: true,
    conversation: {
      lastMessageText: 'Did you take your morning dose?',
      lastMessageSenderId: 'u2',
      lastMessageAt: new Date(),
    },
    unreadCount: 2,
    presence: { online: true, lastSeenAt: new Date() },
  };

  it('renders authorized conversations, unread counts, previews, and locked connections', () => {
    const onSelect = vi.fn();
    render(
      <MemoryRouter>
        <ConversationList
          authorizedContacts={[sampleContact]}
          lockedContacts={[
            { peerUid: 'u3', name: 'Dr. Ali', profileTag: 'pharmacist', canMessage: false },
          ]}
          selectedPeerUid="u2"
          currentUid="u1"
          onSelectPeer={onSelect}
        />
      </MemoryRouter>
    );

    expect(screen.getByText('Sara Khan')).toBeInTheDocument();
    expect(screen.getByText('Did you take your morning dose?')).toBeInTheDocument();
    expect(screen.getByLabelText('2 unread messages')).toHaveTextContent('2');
    expect(screen.getByText('Dr. Ali')).toBeInTheDocument();

    fireEvent.click(screen.getByText('Dr. Ali'));
    expect(onSelect).toHaveBeenCalledWith('u3');
  });

  it('renders messages with read receipts, pagination, retry, offline state, and keyboard send', async () => {
    const onSend = vi.fn().mockResolvedValue(undefined);
    const onRetry = vi.fn();
    const onLoadOlder = vi.fn();

    render(
      <MemoryRouter>
        <ChatWindow
          currentUid="u1"
          selectedContact={sampleContact}
          messages={[
            {
              id: 'm1',
              messageId: 'm1',
              senderId: 'u2',
              senderName: 'Sara Khan',
              recipientId: 'u1',
              text: 'Reminder for morning Metformin',
              messageType: 'medicine_reminder',
              medicineContext: { medicineName: 'Metformin (500 mg)', scheduledTime: '8:00 AM' },
              read: true,
              createdAt: new Date(),
            },
            {
              id: 'm2',
              messageId: 'm2',
              senderId: 'u1',
              recipientId: 'u2',
              text: 'Just took it, thank you!',
              messageType: 'text',
              read: true,
              createdAt: new Date(),
            },
            {
              id: 'm3',
              messageId: 'm3',
              senderId: 'u1',
              recipientId: 'u2',
              text: 'Failed test message',
              messageType: 'text',
              read: false,
              deliveryState: 'failed',
              errorMessage: 'Network error',
              createdAt: new Date(),
            },
          ]}
          hasMore
          isOnline={false}
          onLoadOlder={onLoadOlder}
          onSendMessage={onSend}
          onRetryMessage={onRetry}
        />
      </MemoryRouter>
    );

    expect(screen.getByText(/appear to be offline/i)).toBeInTheDocument();
    expect(screen.getByText('Medicine Reminder')).toBeInTheDocument();
    expect(screen.getByText('Metformin (500 mg)')).toBeInTheDocument();
    expect(screen.getByText('Read')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /load earlier messages/i }));
    expect(onLoadOlder).toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(onRetry).toHaveBeenCalledWith(expect.objectContaining({ messageId: 'm3' }));

    const input = screen.getByLabelText('Message input');
    fireEvent.change(input, { target: { value: 'Checking evening schedule' } });
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: false });

    await waitFor(() => {
      expect(onSend).toHaveBeenCalledWith({
        text: 'Checking evening schedule',
        messageType: 'text',
        medicineContext: null,
      });
    });
  });

  it('locks chat and hides composer when messaging permission is revoked', () => {
    render(
      <MemoryRouter>
        <ChatWindow
          currentUid="u1"
          selectedContact={{ ...sampleContact, canMessage: false }}
          messages={[]}
          onSendMessage={vi.fn()}
          onRetryMessage={vi.fn()}
        />
      </MemoryRouter>
    );

    expect(screen.getByText('Messaging Permission Not Active')).toBeInTheDocument();
    expect(screen.queryByLabelText('Message input')).not.toBeInTheDocument();
  });
});
