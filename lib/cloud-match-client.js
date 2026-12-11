export function assertSessionSynced(outbox, sessionId) {
  if (outbox.getQueue().some(item => item.args?.p_session_id === sessionId)) {
    throw new Error('Match changes are still waiting to sync. Check your connection and retry.');
  }
}

export async function closeCloudSession(client, sessionId, status) {
  const { data, error } = await client.rpc('fn_close_session', { p_session_id: sessionId, p_status: status });
  if (error) throw new Error('Unable to close the cloud session. Please retry.');
  if (!data || data.id !== sessionId || !['completed', 'abandoned'].includes(data.status)) {
    throw new Error('The cloud session was not closed. Please retry.');
  }
  return data;
}

export async function submitMatchResult(token, body, fetchImpl = fetch) {
  if (!token) throw new Error('Your session has expired. Reconnect before confirming.');
  const response = await fetchImpl('/api/match/results', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(body),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.success || !result.result) throw new Error(result?.error || 'Unable to save the result. Please retry.');
  if (result.webhook?.configured && !result.webhook.delivered) {
    const error = new Error('Result saved. External delivery is pending. ' + (result.webhook.error || 'Please wait a minute and retry.'));
    error.resultSaved = true;
    throw error;
  }
  return result;
}
