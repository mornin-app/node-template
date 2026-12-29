// Written by `npm run mornin:sync`. Do not edit: your changes would be lost.

export interface NodeTypes {
  /** Writes a greeting for the given name. */
  hello: {
    fields: {
      /** Name */
      name: string;
    };
    reply:
      /** Greeted */
      | {
          output: "success";
          data: {
            /** Greeting */
            greeting: string;
          };
          message?: string;
          status?: number;
        }
      /** Not greeted */
      | {
          output: "failed";
          data?: Record<string, never>;
          message?: string;
          status?: number;
        };
    longRunning: false;
  };
}

export interface EventTypes {}
