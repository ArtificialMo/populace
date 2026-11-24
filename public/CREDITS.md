# Credits

## Motion capture

Walk style 5 ("Mocap") uses motion data from the **CMU Graphics Lab Motion Capture Database**
(<https://mocap.cs.cmu.edu/>), subject 35, trials 01 (walk) and 17 (jog). The database was
created with funding from NSF EIA-0196217. CMU's terms: the motion capture data may be copied,
modified, or redistributed without permission.

The captured joint angles were converted to a looping gait cycle and retargeted to the robot by
`scripts/dev/mocap-to-gait.ts` (output: `src/robot/mocapGait.data.ts`).

## Everything else

The robot, world, shaders and animation are original and procedural.
