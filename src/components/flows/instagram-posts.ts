'use client';

import { useEffect, useState } from 'react';

export interface InstagramPost {
  id: string;
  caption: string | null;
  permalink: string;
  thumbnail: string | null;
}
export interface InstagramProfile {
  username: string | null;
  picture: string | null;
}
export interface InstagramStory {
  id: string;
  permalink: string;
  thumbnail: string | null;
}
interface StoriesState {
  items: InstagramStory[];
  loading: boolean;
  error: string | null;
}
interface PostsState {
  posts: InstagramPost[];
  after: string | null;
  profile: InstagramProfile;
  loading: boolean;
  error: string | null;
}

const NO_PROFILE: InstagramProfile = { username: null, picture: null };
const FAILED = 'Não foi possível carregar as publicações.';

async function fetchPosts(after?: string): Promise<PostsState> {
  try {
    const response = await fetch(`/api/integrations/instagram/posts${after ? `?after=${encodeURIComponent(after)}` : ''}`);
    const json = await response.json();
    if (!response.ok) throw new Error(json.error || FAILED);
    return { posts: json.posts, after: json.after, profile: json.profile ?? NO_PROFILE, loading: false, error: null };
  } catch (error) {
    const reason = error instanceof SyntaxError || error instanceof TypeError ? FAILED : (error as Error).message;
    return { posts: [], after: null, profile: NO_PROFILE, loading: false, error: reason };
  }
}

const STORIES_FAILED = 'Não foi possível carregar os stories.';

async function fetchStories(): Promise<StoriesState> {
  try {
    const response = await fetch('/api/integrations/instagram/stories');
    const json = await response.json();
    if (!response.ok) return { items: [], loading: false, error: json.error || STORIES_FAILED };
    return { items: json.stories, loading: false, error: null };
  } catch {
    return { items: [], loading: false, error: STORIES_FAILED };
  }
}

/** Read once per screen and handed to the form and to the phone. */
export function useInstagramPosts(enabled = true, withStories = false) {
  const [stories, setStories] = useState<StoriesState>({ items: [], loading: true, error: null });
  useEffect(() => {
    if (!withStories) return;
    let live = true;
    void fetchStories().then((next) => live && setStories(next));
    return () => {
      live = false;
    };
  }, [withStories]);
  const [state, setState] = useState<PostsState>({ posts: [], after: null, profile: NO_PROFILE, loading: true, error: null });
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    void fetchPosts().then((next) => live && setState(next));
    return () => {
      live = false;
    };
  }, [enabled]);
  const more = async () => {
    if (!state.after || state.loading) return;
    setState((s) => ({ ...s, loading: true }));
    const next = await fetchPosts(state.after);
    setState((s) => next.error
      ? { ...s, loading: false, error: next.error }
      : { ...next, profile: s.profile, posts: [...s.posts, ...next.posts.filter((post) => !s.posts.some(({ id }) => id === post.id))] });
  };
  return { ...state, more, stories };
}
export type InstagramPosts = ReturnType<typeof useInstagramPosts>;
