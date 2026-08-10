import { useState, useEffect, useRef } from 'react';
import { useCalorieCounter } from './useCalorieCounter';
import { openDB } from '../lib/offlineDb'; 
import { supabase } from '../lib/supabase'; 

function generateUUID() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function useRunSession() {
  const [sessionActive, setSessionActive] = useState(false);
  const [sessionId, setSessionId] = useState(null);
  const [duration, setDuration] = useState(0);
  const [distance, setDistance] = useState(0);
  
  // Scoring points tracking variables
  const [capturePoints, setCapturePoints] = useState(0);

  const trackerIntervalRef = useRef(null);

  const { calories } = useCalorieCounter(distance, duration);

  // Real-time score compilation: capturePoints + (1 point per 100 meters run)
  const distancePoints = Math.floor(distance / 100);
  const sessionScore = capturePoints + distancePoints;

  // Hot recovery on mount
  useEffect(() => {
    const savedSession = localStorage.getItem('run_session_hot_recovery');
    if (savedSession) {
      try {
        const parsed = JSON.parse(savedSession);
        setSessionId(parsed.id);
        setDistance(parsed.distance);
        setDuration(parsed.duration);
        setCapturePoints(parsed.capturePoints || 0);
        setSessionActive(true);
      } catch (e) {
        console.warn('Could not restore session state:', e);
      }
    }
  }, []);

  // Update localStorage back-up file as parameters change
  useEffect(() => {
    if (sessionActive && sessionId) {
      localStorage.setItem('run_session_hot_recovery', JSON.stringify({
        id: sessionId,
        distance,
        duration,
        capturePoints
      }));
    } else {
      localStorage.removeItem('run_session_hot_recovery');
    }
  }, [sessionActive, sessionId, distance, duration, capturePoints]);

  // Handle active session duration timer tick
  useEffect(() => {
    if (sessionActive) {
      trackerIntervalRef.current = setInterval(() => {
        setDuration((prev) => prev + 1);
      }, 1000);
    } else {
      if (trackerIntervalRef.current) {
        clearInterval(trackerIntervalRef.current);
        trackerIntervalRef.current = null;
      }
    }
    return () => {
      if (trackerIntervalRef.current) clearInterval(trackerIntervalRef.current);
    };
  }, [sessionActive]);

  const startSession = async () => {
    const nextUUID = generateUUID();
    setSessionId(nextUUID);
    setDuration(0);
    setDistance(0);
    setCapturePoints(0);
    setSessionActive(true);

    // Instantly write active session skeleton with 0 metrics to satisfy foreign keys
    if (navigator.onLine) {
      try {
        const { data: { session: authSession } } = await supabase.auth.getSession();
        const userId = authSession?.user?.id;
        if (userId) {
          await supabase
            .from('sessions')
            .insert({
              id: nextUUID,
              user_id: userId,
              started_at: new Date().toISOString(),
              status: 'active',
              distance_m: 0,
              calories: 0,
              duration_s: 0,
              score: 0 // Initialize score
            });
        }
      } catch (err) {
        console.warn('Could not initialize active database session. Queued as local draft:', err);
      }
    }
  };

  const endSession = () => {
    setSessionActive(false);
    
    // Save final stats record to IndexedDB sync queue
    try {
      openDB().then((db) => { 
        const tx = db.transaction('traces', 'readwrite');
        const store = tx.objectStore('traces');
        
        store.add({
          session_id: sessionId,
          distance_m: distance,
          calories_kcal: calories,
          duration_s: duration,
          timestamp: new Date().toISOString(),
          status: 'ended',
          score: sessionScore, // Queues final calculated run session score
          synced: false
        });
      });
    } catch (e) {
      console.error('Could not queue session tracing stats:', e);
    }

    // Award distance-based running points directly to user's profiles score in database
    if (navigator.onLine && distancePoints > 0) {
      supabase.auth.getSession().then(({ data: { session: authSession } }) => {
        const userId = authSession?.user?.id;
        if (userId) {
          supabase.rpc('increment_user_score', {
            target_user_id: userId,
            points_to_add: distancePoints
          });
        }
      });
    }

    setSessionId(null);
    setDuration(0); 
    setDistance(0); 
    setCapturePoints(0);
  };

  const addTrackedDistance = (meters) => {
    if (sessionActive) {
      setDistance((prev) => prev + meters);
    }
  };

  const addCapturePoints = (points) => {
    if (sessionActive) {
      setCapturePoints((prev) => prev + points);
    }
  };

  return {
    sessionActive,
    sessionId,
    duration,
    distance,
    calories,
    sessionScore, // Exposes combined session score
    startSession,
    endSession,
    addTrackedDistance,
    addCapturePoints // Exposes trigger to increment points
  };
}