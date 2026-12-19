import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useAuth } from '../hooks/useAuth';
import {
  addIceCandidateDoc,
  answerCallInvite,
  checkUserBusyInCall,
  cleanupCallSignaling,
  createCallInvite,
  fetchIceServers,
  notifyIncomingCallPush,
  subscribeToCallDoc,
  subscribeToIceCandidates,
  subscribeToIncomingCalls,
  updateCallStatus,
} from '../services/callService';
import {
  createWebRtcSession,
  hasMultipleCameras,
  isAudioOutputSelectionSupported,
  listAudioOutputDevices,
  requestLocalMedia,
  stopMediaStream,
} from '../services/webrtcEngine';
import {
  DEFAULT_CALL_RING_TIMEOUT_MS,
  generateCallId,
  getCallStatusDisplayLabel,
  isCallExpired,
  TERMINAL_CALL_STATUSES,
  toCallMillis,
  VALID_CALL_TYPES,
} from '../utils/callValidation';

const CallContext = createContext(null);

export function CallProvider({ children }) {
  const { firebaseUser, userProfile } = useAuth();
  const uid = firebaseUser?.uid || null;

  const [incomingCall, setIncomingCall] = useState(null);
  const [activeCall, setActiveCall] = useState(null);
  const [localStream, setLocalStream] = useState(null);
  const [remoteStream, setRemoteStream] = useState(null);
  const [isMuted, setIsMuted] = useState(false);
  const [isCameraOff, setIsCameraOff] = useState(false);
  const [facingMode, setFacingMode] = useState('user');
  const [canSwitchCamera, setCanSwitchCamera] = useState(false);
  const [audioOutputs, setAudioOutputs] = useState([]);
  const [selectedAudioOutputId, setSelectedAudioOutputId] = useState('');
  const [speakerEnabled, setSpeakerEnabled] = useState(true);
  const [callError, setCallError] = useState('');
  const [durationSeconds, setDurationSeconds] = useState(0);

  const sessionRef = useRef(null);
  const localStreamRef = useRef(null);
  const activeCallRef = useRef(null);
  const callDocUnsubRef = useRef(null);
  const candidatesUnsubRef = useRef(null);
  const ringTimeoutRef = useRef(null);
  const terminalCloseTimerRef = useRef(null);
  const handledIncomingIdsRef = useRef(new Set());
  const connectedAtMsRef = useRef(0);

  useEffect(() => {
    activeCallRef.current = activeCall;
  }, [activeCall]);

  const clearTimersAndListeners = useCallback(() => {
    if (ringTimeoutRef.current) {
      clearTimeout(ringTimeoutRef.current);
      ringTimeoutRef.current = null;
    }
    if (terminalCloseTimerRef.current) {
      clearTimeout(terminalCloseTimerRef.current);
      terminalCloseTimerRef.current = null;
    }
    if (callDocUnsubRef.current) {
      callDocUnsubRef.current();
      callDocUnsubRef.current = null;
    }
    if (candidatesUnsubRef.current) {
      candidatesUnsubRef.current();
      candidatesUnsubRef.current = null;
    }
  }, []);

  const releaseMediaAndSession = useCallback(() => {
    if (sessionRef.current) {
      sessionRef.current.close();
      sessionRef.current = null;
    }
    if (localStreamRef.current) {
      stopMediaStream(localStreamRef.current);
      localStreamRef.current = null;
    }
    setLocalStream(null);
    setRemoteStream(null);
    setIsMuted(false);
    setIsCameraOff(false);
    setFacingMode('user');
    setCanSwitchCamera(false);
    connectedAtMsRef.current = 0;
  }, []);

  const finalizeCallUi = useCallback(
    (finalStatus, message = '') => {
      const current = activeCallRef.current;
      clearTimersAndListeners();
      releaseMediaAndSession();

      if (current?.callId) {
        cleanupCallSignaling(current.callId, firebaseUser).catch(() => {});
      }

      if (!current) return;

      setActiveCall((prev) =>
        prev
          ? {
              ...prev,
              status: finalStatus,
              statusLabel: message || getCallStatusDisplayLabel(finalStatus),
            }
          : null
      );

      terminalCloseTimerRef.current = setTimeout(() => {
        setActiveCall(null);
        setDurationSeconds(0);
      }, 2200);
    },
    [clearTimersAndListeners, releaseMediaAndSession, firebaseUser]
  );

  // Live duration timer — runs ONLY while WebRTC confirms `connected`
  useEffect(() => {
    if (activeCall?.status !== 'connected') return undefined;
    if (!connectedAtMsRef.current) {
      connectedAtMsRef.current = Date.now();
    }
    const interval = setInterval(() => {
      setDurationSeconds(Math.max(0, Math.floor((Date.now() - connectedAtMsRef.current) / 1000)));
    }, 1000);
    return () => clearInterval(interval);
  }, [activeCall?.status]);

  // Global listener for incoming ringing calls (works from ANY route in Medi Reminder)
  useEffect(() => {
    if (!uid) {
      setIncomingCall(null);
      return undefined;
    }

    const unsub = subscribeToIncomingCalls(
      uid,
      (ringingCalls) => {
        if (!ringingCalls || ringingCalls.length === 0) {
          setIncomingCall(null);
          return;
        }

        // Ignore already-handled or expired invitations
        const next = ringingCalls.find(
          (c) =>
            c.callerId !== uid &&
            !handledIncomingIdsRef.current.has(c.callId || c.id) &&
            !isCallExpired(c)
        );

        if (!next) {
          setIncomingCall(null);
          return;
        }

        // If user is already busy in an active call, automatically signal busy
        if (activeCallRef.current && !TERMINAL_CALL_STATUSES.has(activeCallRef.current.status)) {
          const callId = next.callId || next.id;
          handledIncomingIdsRef.current.add(callId);
          updateCallStatus(callId, {
            status: 'rejected',
            endedBy: uid,
            rejectionReason: 'busy',
          });
          return;
        }

        setIncomingCall(next);
      },
      () => {
        // Non-fatal: e.g. rules not yet published
      }
    );

    return () => unsub();
  }, [uid]);

  // Also clear incoming call prompt if it expires locally while ringing
  useEffect(() => {
    if (!incomingCall) return undefined;
    const expiresMs =
      toCallMillis(incomingCall.expiresAt) || Number(incomingCall.expiresAtMs || 0);
    if (!expiresMs) return undefined;

    const remaining = expiresMs - Date.now();
    if (remaining <= 0) {
      setIncomingCall(null);
      return undefined;
    }

    const timer = setTimeout(() => {
      setIncomingCall((prev) =>
        prev && (prev.callId || prev.id) === (incomingCall.callId || incomingCall.id)
          ? null
          : prev
      );
    }, remaining + 300);
    return () => clearTimeout(timer);
  }, [incomingCall]);

  // Ensure media devices are released if the app unmounts or window closes
  useEffect(() => {
    const handleBeforeUnload = () => {
      const current = activeCallRef.current;
      if (current?.callId && !TERMINAL_CALL_STATUSES.has(current.status)) {
        updateCallStatus(current.callId, {
          status: current.status === 'ringing' ? 'cancelled' : 'ended',
          endedBy: uid || 'user',
          durationSeconds: connectedAtMsRef.current
            ? Math.max(0, Math.floor((Date.now() - connectedAtMsRef.current) / 1000))
            : 0,
        });
      }
      releaseMediaAndSession();
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      clearTimersAndListeners();
      releaseMediaAndSession();
    };
  }, [uid, clearTimersAndListeners, releaseMediaAndSession]);

  const refreshMediaCapabilities = useCallback(async (callType) => {
    const [outputs, multiCam] = await Promise.all([
      listAudioOutputDevices(),
      callType === 'video' ? hasMultipleCameras() : Promise.resolve(false),
    ]);
    setAudioOutputs(outputs);
    setCanSwitchCamera(multiCam);
  }, []);

  /**
   * Initiates a 1-to-1 Voice or Video call to an accepted connection with communication permission.
   */
  const startCall = useCallback(
    async ({ peerContact, callType = 'voice' }) => {
      setCallError('');
      if (!uid || !firebaseUser) {
        const msg = 'You must be signed in to start a call.';
        setCallError(msg);
        return { started: false, error: msg };
      }
      if (!VALID_CALL_TYPES.has(callType)) {
        return { started: false, error: 'Invalid call type.' };
      }
      if (!peerContact?.peerUid || !peerContact?.canMessage) {
        const msg =
          'Calling is only available for accepted connections with Private Messaging enabled.';
        setCallError(msg);
        return { started: false, error: msg };
      }
      if (activeCallRef.current && !TERMINAL_CALL_STATUSES.has(activeCallRef.current.status)) {
        const msg = 'You are already in an active call.';
        setCallError(msg);
        return { started: false, error: msg };
      }

      // Check if recipient is already in another active call (best-effort presence check)
      const peerBusy = await checkUserBusyInCall(peerContact.peerUid);
      if (peerBusy) {
        const msg = `${peerContact.name || 'This user'} is currently on another call. Please try again shortly.`;
        setCallError(msg);
        return { started: false, error: msg };
      }

      const callId = generateCallId();
      handledIncomingIdsRef.current.add(callId);
      setDurationSeconds(0);
      connectedAtMsRef.current = 0;

      setActiveCall({
        callId,
        direction: 'outgoing',
        callType,
        peerUid: peerContact.peerUid,
        peerName: peerContact.name || 'Connected User',
        peerPhoto: peerContact.photo || '',
        status: 'calling',
        statusLabel: 'Calling...',
        turnConfigured: false,
      });

      let stream = null;
      try {
        // 1. Request microphone (or camera + microphone) permission
        stream = await requestLocalMedia(callType, 'user');
        localStreamRef.current = stream;
        setLocalStream(stream);
        setIsMuted(false);
        setIsCameraOff(false);
        setFacingMode('user');
        refreshMediaCapabilities(callType);

        // 2. Fetch STUN + short-lived server-authenticated TURN credentials
        const iceConfig = await fetchIceServers(firebaseUser);

        // 3. Initialize real WebRTC RTCPeerConnection
        const session = createWebRtcSession({
          iceServers: iceConfig.iceServers,
          localStream: stream,
          callType,
          onIceCandidate: (candidate) => {
            addIceCandidateDoc(callId, 'offerCandidates', candidate).catch(() => {});
          },
          onRemoteStream: (rStream) => {
            setRemoteStream(rStream);
          },
          onConnected: () => {
            if (!connectedAtMsRef.current) {
              connectedAtMsRef.current = Date.now();
            }
            setActiveCall((prev) =>
              prev ? { ...prev, status: 'connected', statusLabel: 'Connected' } : null
            );
            updateCallStatus(callId, { status: 'connected' });
          },
          onReconnecting: () => {
            setActiveCall((prev) =>
              prev && prev.status === 'connected'
                ? { ...prev, status: 'connecting', statusLabel: 'Reconnecting...' }
                : prev
            );
          },
          onFailed: (reason) => {
            updateCallStatus(callId, {
              status: 'failed',
              endedBy: uid,
              rejectionReason: reason,
            });
            setCallError(reason);
            finalizeCallUi('failed', 'Call Failed');
          },
        });
        sessionRef.current = session;

        // 4. Generate SDP Offer & save call invitation in Firestore
        const offer = await session.createOffer();
        await createCallInvite({
          callId,
          callerId: uid,
          callerName: userProfile?.fullName || firebaseUser.displayName || 'Medi Reminder User',
          callerPhoto: userProfile?.profileImage || '',
          receiverId: peerContact.peerUid,
          receiverName: peerContact.name || 'Connected User',
          receiverPhoto: peerContact.photo || '',
          callType,
          offer,
          ringTimeoutMs: DEFAULT_CALL_RING_TIMEOUT_MS,
        });

        setActiveCall((prev) =>
          prev
            ? {
                ...prev,
                status: 'ringing',
                statusLabel: 'Ringing...',
                turnConfigured: iceConfig.turnConfigured,
              }
            : null
        );

        // 5. Notify recipient via FCM (best-effort for background web delivery)
        notifyIncomingCallPush(firebaseUser, {
          callId,
          receiverId: peerContact.peerUid,
          callType,
        });

        // 6. Listen for receiver's SDP answer and call state updates
        callDocUnsubRef.current = subscribeToCallDoc(
          callId,
          async (docData) => {
            if (!docData) return;

            if (docData.answer && sessionRef.current) {
              if (ringTimeoutRef.current) {
                clearTimeout(ringTimeoutRef.current);
                ringTimeoutRef.current = null;
              }
              setActiveCall((prev) =>
                prev && prev.status !== 'connected'
                  ? { ...prev, status: 'connecting', statusLabel: 'Connecting...' }
                  : prev
              );
              try {
                await sessionRef.current.applyRemoteAnswer(docData.answer);
              } catch {
                // Ignore duplicate answer application
              }
            }

            if (TERMINAL_CALL_STATUSES.has(docData.status)) {
              const label =
                docData.status === 'rejected' && docData.rejectionReason === 'busy'
                  ? 'User is busy on another call'
                  : getCallStatusDisplayLabel(docData.status);
              finalizeCallUi(docData.status, label);
            }
          },
          () => {}
        );

        // 7. Listen for receiver's ICE candidates
        candidatesUnsubRef.current = subscribeToIceCandidates(
          callId,
          'answerCandidates',
          (candidateInit) => {
            sessionRef.current?.addRemoteIceCandidate(candidateInit);
          }
        );

        // 8. Ring timeout (45s) -> Missed
        ringTimeoutRef.current = setTimeout(() => {
          const curr = activeCallRef.current;
          if (curr?.callId === callId && curr.status === 'ringing') {
            updateCallStatus(callId, {
              status: 'missed',
              endedBy: 'system',
              rejectionReason: 'no_answer',
            });
            finalizeCallUi('missed', 'No Answer');
          }
        }, DEFAULT_CALL_RING_TIMEOUT_MS);

        return { started: true, callId };
      } catch (err) {
        stopMediaStream(stream);
        clearTimersAndListeners();
        releaseMediaAndSession();
        const errMsg = err?.message || 'Unable to start call.';
        setCallError(errMsg);
        setActiveCall(null);
        return { started: false, error: errMsg };
      }
    },
    [
      uid,
      firebaseUser,
      userProfile,
      clearTimersAndListeners,
      releaseMediaAndSession,
      refreshMediaCapabilities,
      finalizeCallUi,
    ]
  );

  /**
   * Accepts an incoming call. ONLY requests microphone/camera permissions AFTER explicit accept!
   */
  const acceptIncomingCall = useCallback(async () => {
    const call = incomingCall;
    if (!call || !uid || !firebaseUser) return;

    const callId = call.callId || call.id;
    handledIncomingIdsRef.current.add(callId);
    setIncomingCall(null);
    setCallError('');
    setDurationSeconds(0);
    connectedAtMsRef.current = 0;

    if (isCallExpired(call)) {
      setCallError('This call invitation has already expired.');
      return;
    }

    const callType = VALID_CALL_TYPES.has(call.callType) ? call.callType : 'voice';

    setActiveCall({
      callId,
      direction: 'incoming',
      callType,
      peerUid: call.callerId,
      peerName: call.callerName || 'Connected User',
      peerPhoto: call.callerPhoto || '',
      status: 'connecting',
      statusLabel: 'Connecting...',
      turnConfigured: false,
    });

    let stream = null;
    try {
      // 1. Activate mic (and camera for video calls) ONLY after receiver clicks Accept
      stream = await requestLocalMedia(callType, 'user');
      localStreamRef.current = stream;
      setLocalStream(stream);
      setIsMuted(false);
      setIsCameraOff(false);
      setFacingMode('user');
      refreshMediaCapabilities(callType);

      // 2. Fetch STUN + server-authenticated TURN credentials
      const iceConfig = await fetchIceServers(firebaseUser);
      setActiveCall((prev) =>
        prev ? { ...prev, turnConfigured: iceConfig.turnConfigured } : null
      );

      // 3. Create real WebRTC session
      const session = createWebRtcSession({
        iceServers: iceConfig.iceServers,
        localStream: stream,
        callType,
        onIceCandidate: (candidate) => {
          addIceCandidateDoc(callId, 'answerCandidates', candidate).catch(() => {});
        },
        onRemoteStream: (rStream) => {
          setRemoteStream(rStream);
        },
        onConnected: () => {
          if (!connectedAtMsRef.current) {
            connectedAtMsRef.current = Date.now();
          }
          setActiveCall((prev) =>
            prev ? { ...prev, status: 'connected', statusLabel: 'Connected' } : null
          );
          updateCallStatus(callId, { status: 'connected' });
        },
        onReconnecting: () => {
          setActiveCall((prev) =>
            prev && prev.status === 'connected'
              ? { ...prev, status: 'connecting', statusLabel: 'Reconnecting...' }
              : prev
          );
        },
        onFailed: (reason) => {
          updateCallStatus(callId, {
            status: 'failed',
            endedBy: uid,
            rejectionReason: reason,
          });
          setCallError(reason);
          finalizeCallUi('failed', 'Call Failed');
        },
      });
      sessionRef.current = session;

      // 4. Apply caller's SDP offer & write SDP answer to Firestore
      if (!call.offer?.sdp) {
        throw new Error('Call signaling offer is missing or expired.');
      }
      const answer = await session.applyRemoteOfferAndCreateAnswer(call.offer);
      await answerCallInvite(callId, answer);

      // 5. Subscribe to caller's ICE candidates
      candidatesUnsubRef.current = subscribeToIceCandidates(
        callId,
        'offerCandidates',
        (candidateInit) => {
          sessionRef.current?.addRemoteIceCandidate(candidateInit);
        }
      );

      // 6. Subscribe to call status updates (e.g. caller ended call)
      callDocUnsubRef.current = subscribeToCallDoc(callId, (docData) => {
        if (!docData) return;
        if (TERMINAL_CALL_STATUSES.has(docData.status)) {
          finalizeCallUi(docData.status, getCallStatusDisplayLabel(docData.status));
        }
      });
    } catch (err) {
      stopMediaStream(stream);
      clearTimersAndListeners();
      releaseMediaAndSession();
      const errMsg = err?.message || 'Unable to accept call.';
      setCallError(errMsg);
      await updateCallStatus(callId, {
        status: 'failed',
        endedBy: uid,
        rejectionReason: errMsg.slice(0, 160),
      });
      setActiveCall(null);
    }
  }, [
    incomingCall,
    uid,
    firebaseUser,
    clearTimersAndListeners,
    releaseMediaAndSession,
    refreshMediaCapabilities,
    finalizeCallUi,
  ]);

  const rejectIncomingCall = useCallback(
    async (reason = 'declined') => {
      const call = incomingCall;
      if (!call || !uid) return;
      const callId = call.callId || call.id;
      handledIncomingIdsRef.current.add(callId);
      setIncomingCall(null);
      await updateCallStatus(callId, {
        status: 'rejected',
        endedBy: uid,
        rejectionReason: reason,
      });
      cleanupCallSignaling(callId, firebaseUser).catch(() => {});
    },
    [incomingCall, uid, firebaseUser]
  );

  const endActiveCall = useCallback(async () => {
    const current = activeCallRef.current;
    if (!current || !uid) {
      clearTimersAndListeners();
      releaseMediaAndSession();
      setActiveCall(null);
      return;
    }

    const callId = current.callId;
    const isCancel = current.direction === 'outgoing' && current.status === 'ringing';
    const nextStatus = isCancel ? 'cancelled' : 'ended';
    const finalDuration = connectedAtMsRef.current
      ? Math.max(0, Math.floor((Date.now() - connectedAtMsRef.current) / 1000))
      : 0;

    await updateCallStatus(callId, {
      status: nextStatus,
      endedBy: uid,
      durationSeconds: finalDuration,
    });
    finalizeCallUi(nextStatus, isCancel ? 'Call Cancelled' : 'Call Ended');
  }, [uid, clearTimersAndListeners, releaseMediaAndSession, finalizeCallUi]);

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const next = !prev;
      sessionRef.current?.setMicrophoneMuted(next);
      return next;
    });
  }, []);

  const toggleCamera = useCallback(() => {
    setIsCameraOff((prev) => {
      const next = !prev;
      sessionRef.current?.setCameraEnabled(!next);
      return next;
    });
  }, []);

  const switchCamera = useCallback(async () => {
    if (!sessionRef.current) return;
    try {
      const nextFacing = await sessionRef.current.switchCamera();
      setFacingMode(nextFacing);
    } catch (err) {
      setCallError(err?.message || 'Unable to switch camera on this device.');
    }
  }, []);

  const toggleSpeaker = useCallback(() => {
    setSpeakerEnabled((prev) => !prev);
  }, []);

  const selectAudioOutput = useCallback((deviceId) => {
    setSelectedAudioOutputId(deviceId);
  }, []);

  const dismissCallError = useCallback(() => {
    setCallError('');
  }, []);

  const value = useMemo(
    () => ({
      incomingCall,
      activeCall,
      localStream,
      remoteStream,
      isMuted,
      isCameraOff,
      facingMode,
      canSwitchCamera,
      audioOutputs,
      selectedAudioOutputId,
      speakerEnabled,
      supportsAudioOutputSwitch: isAudioOutputSelectionSupported(),
      durationSeconds,
      callError,
      startCall,
      acceptIncomingCall,
      rejectIncomingCall,
      endActiveCall,
      toggleMute,
      toggleCamera,
      switchCamera,
      toggleSpeaker,
      selectAudioOutput,
      dismissCallError,
    }),
    [
      incomingCall,
      activeCall,
      localStream,
      remoteStream,
      isMuted,
      isCameraOff,
      facingMode,
      canSwitchCamera,
      audioOutputs,
      selectedAudioOutputId,
      speakerEnabled,
      durationSeconds,
      callError,
      startCall,
      acceptIncomingCall,
      rejectIncomingCall,
      endActiveCall,
      toggleMute,
      toggleCamera,
      switchCamera,
      toggleSpeaker,
      selectAudioOutput,
      dismissCallError,
    ]
  );

  return <CallContext.Provider value={value}>{children}</CallContext.Provider>;
}

export function useCall() {
  const ctx = useContext(CallContext);
  if (!ctx) {
    throw new Error('useCall must be used inside CallProvider');
  }
  return ctx;
}

export function useOptionalCall() {
  return useContext(CallContext);
}
