<script context="module">
// @ts-nocheck

  import { Client } from '@heroiclabs/nakama-js';

  export const SSL =
    import.meta.env.VITE_IP_ADDRESS !== 'localhost' &&
    import.meta.env.VITE_IP_ADDRESS !== '127.0.0.1';

  export const client = new Client(
    import.meta.env.VITE_NAKAMA_SERVER_TOKEN,
    import.meta.env.VITE_IP_ADDRESS,
    import.meta.env.VITE_PORT,
    SSL,
  );
</script>
