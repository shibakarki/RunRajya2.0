import { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';

export function useLeaderboard(scope = 'rupandehi') {
  const [rankings, setRankings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    async function fetchRankings() {
      setLoading(true);
      setError(null);

      // Local District Rankings (Rupandehi)
      if (scope === 'rupandehi') {
        try {
          // Fetch profiles natively ordered by score descending (database-driven leaderboard)
          const { data, error: queryError } = await supabase
            .from('profiles')
            .select('id, name, faction_id, score')
            .order('score', { ascending: false });

          if (queryError) throw queryError;

          const calculatedRanks = (data || []).map((profile) => {
            return {
              userId: profile.id,
              username: profile.name || 'Explorer',
              factionId: profile.faction_id,
              score: profile.score || 0 // Retrieve score directly
            };
          });

          setRankings(calculatedRanks);
        } catch (err) {
          console.error('Failed to load local leaderboard:', err);
          setError(err.message || 'Error pulling leaderboard indexes.');
        } finally {
          setLoading(false);
        }
      } 
      
      // Global Rankings
      else if (scope === 'global') {
        setRankings([]); 
        setLoading(false);
      }
    }

    fetchRankings();
  }, [scope]);

  return { rankings, loading, error, isGlobalComingSoon: scope === 'global' };
}